-- =====================================================================
-- GameState (ModuleScript)
-- 위치: ServerScriptService > GameState
-- 모든 서버 스크립트가 공유하는 상태 저장소 + 공용 함수
-- (ModuleScript는 서버에서 한 번만 실행되므로 모든 스크립트가 같은 테이블을 공유)
-- =====================================================================

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Workspace = game:GetService("Workspace")

local GameConfig = require(ReplicatedStorage:WaitForChild("GameConfig"))

local GameState = {}
GameState.Config = GameConfig
GameState.PlayerData = {}   -- [Player] = 플레이어 데이터
GameState.Bases = {}        -- [기지번호] = 기지 정보
GameState.BaseCount = 0
GameState.Eggs = {}         -- [알 Part] = 알 정보
GameState.Hooks = {}        -- 스크립트 간 연결 함수 (예: Hooks.DropCarriedEgg)

-- ---------------------------------------------------------------------
-- 서버 내부 신호 (BindableEvent) - nil 대신 false 를 전달
-- ---------------------------------------------------------------------
local function newSignal(name)
	local event = Instance.new("BindableEvent")
	event.Name = name
	return event
end

GameState.Signals = {
	BaseOwnerChanged = newSignal("BaseOwnerChanged"), -- (baseIndex, newOwner|false, oldOwner|false)
	SlotChanged = newSignal("SlotChanged"),           -- (baseIndex, slotIndex)
	CharacterReady = newSignal("CharacterReady"),     -- (player, character)
	PlayerDataReady = newSignal("PlayerDataReady"),   -- (player)
}

-- ---------------------------------------------------------------------
-- 원격 이벤트 준비 (ReplicatedStorage > Remotes)
-- ---------------------------------------------------------------------
local REMOTE_DEFINITIONS = {
	{ Name = GameConfig.RemoteNames.StealAlert, ClassName = "RemoteEvent" },
	{ Name = GameConfig.RemoteNames.Notify, ClassName = "RemoteEvent" },
	{ Name = GameConfig.RemoteNames.Knockback, ClassName = "RemoteEvent" },
	{ Name = GameConfig.RemoteNames.ShopRequest, ClassName = "RemoteFunction" },
}

local remotesFolder = ReplicatedStorage:FindFirstChild("Remotes")
if not remotesFolder then
	remotesFolder = Instance.new("Folder")
	remotesFolder.Name = "Remotes"
	remotesFolder.Parent = ReplicatedStorage
end

for _, definition in ipairs(REMOTE_DEFINITIONS) do
	local existing = remotesFolder:FindFirstChild(definition.Name)
	if existing and not existing:IsA(definition.ClassName) then
		existing:Destroy()
		existing = nil
	end
	if not existing then
		local remote = Instance.new(definition.ClassName)
		remote.Name = definition.Name
		remote.Parent = remotesFolder
	end
end

function GameState.GetRemote(name)
	return remotesFolder:FindFirstChild(name)
end

-- ---------------------------------------------------------------------
-- 플레이어 데이터
-- ---------------------------------------------------------------------
function GameState.CreatePlayerData(player)
	local data = {
		Player = player,
		BaseIndex = nil,
		SpeedLevel = 0,
		OwnedWeapons = { WoodenBat = true },
		CarriedEgg = nil,
		LastSwing = 0,
	}
	GameState.PlayerData[player] = data

	player:SetAttribute("BaseIndex", 0)
	player:SetAttribute("SpeedLevel", 0)
	player:SetAttribute("OwnsSteelBat", false)
	player:SetAttribute("OwnsGoldenBat", false)
	player:SetAttribute("IsCarrying", false)
	return data
end

function GameState.GetData(player)
	return GameState.PlayerData[player]
end

function GameState.WaitForData(player, timeout)
	timeout = timeout or 10
	local startTime = os.clock()
	while not GameState.PlayerData[player] and player.Parent and os.clock() - startTime < timeout do
		task.wait(0.05)
	end
	return GameState.PlayerData[player]
end

function GameState.RemovePlayerData(player)
	GameState.PlayerData[player] = nil
end

-- ---------------------------------------------------------------------
-- 리더보드 (Cash / Steals)
-- ---------------------------------------------------------------------
function GameState.GetStat(player, statName)
	local leaderstats = player and player:FindFirstChild("leaderstats")
	return leaderstats and leaderstats:FindFirstChild(statName)
end

function GameState.GetCash(player)
	local cash = GameState.GetStat(player, "Cash")
	return cash and cash.Value or 0
end

function GameState.AddCash(player, amount)
	local cash = GameState.GetStat(player, "Cash")
	amount = math.floor(tonumber(amount) or 0)
	if cash and amount > 0 then
		cash.Value += amount
		return true
	end
	return false
end

function GameState.SpendCash(player, amount)
	local cash = GameState.GetStat(player, "Cash")
	amount = math.floor(tonumber(amount) or 0)
	if cash and amount >= 0 and cash.Value >= amount then
		cash.Value -= amount
		return true
	end
	return false
end

function GameState.AddSteals(player, amount)
	local steals = GameState.GetStat(player, "Steals")
	if steals and amount > 0 then
		steals.Value += amount
	end
end

-- ---------------------------------------------------------------------
-- 안내 메시지 (클라이언트 토스트)
-- kind: "Info" | "Success" | "Warning" | "Error"
-- ---------------------------------------------------------------------
function GameState.Notify(player, message, kind)
	local remote = GameState.GetRemote(GameConfig.RemoteNames.Notify)
	if remote and player and player.Parent == Players then
		remote:FireClient(player, message, kind or "Info")
	end
end

-- ---------------------------------------------------------------------
-- 캐릭터 도우미
-- ---------------------------------------------------------------------
function GameState.GetCharacterParts(player)
	local character = player and player.Character
	if not character or not character.Parent then
		return nil
	end
	local humanoid = character:FindFirstChildOfClass("Humanoid")
	local root = character:FindFirstChild("HumanoidRootPart")
	if not humanoid or not root or humanoid.Health <= 0 then
		return nil
	end
	return character, humanoid, root
end

-- ---------------------------------------------------------------------
-- 무기 보유 / 이동 속도
-- ---------------------------------------------------------------------
function GameState.OwnsWeapon(player, weaponId)
	local data = GameState.GetData(player)
	return data ~= nil and data.OwnedWeapons[weaponId] == true
end

function GameState.GiveWeaponOwnership(player, weaponId)
	local data = GameState.GetData(player)
	if not data or not GameConfig.Weapons[weaponId] then
		return false
	end
	data.OwnedWeapons[weaponId] = true
	player:SetAttribute("Owns" .. weaponId, true)
	return true
end

function GameState.GetBestWeaponId(player)
	local data = GameState.GetData(player)
	local bestId, bestRank = "WoodenBat", 0
	if data then
		for weaponId, owned in pairs(data.OwnedWeapons) do
			local weapon = GameConfig.Weapons[weaponId]
			if owned and weapon and weapon.Rank > bestRank then
				bestId, bestRank = weaponId, weapon.Rank
			end
		end
	end
	return bestId
end

function GameState.HasCarryImmunity(player)
	local data = GameState.GetData(player)
	if not data then
		return false
	end
	for weaponId, owned in pairs(data.OwnedWeapons) do
		local weapon = GameConfig.Weapons[weaponId]
		if owned and weapon and weapon.IgnoreCarryPenalty then
			return true
		end
	end
	return false
end

function GameState.GetBaseSpeed(player)
	local data = GameState.GetData(player)
	local level = data and data.SpeedLevel or 0
	return GameConfig.BaseWalkSpeed + level * GameConfig.SpeedUpgrade.SpeedPerLevel
end

function GameState.UpdateWalkSpeed(player)
	local data = GameState.GetData(player)
	local character = player and player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	if not data or not humanoid then
		return
	end
	local speed = GameState.GetBaseSpeed(player)
	if data.CarriedEgg and not GameState.HasCarryImmunity(player) then
		speed *= GameConfig.CarrySpeedMultiplier
	end
	humanoid.WalkSpeed = speed
end

-- ---------------------------------------------------------------------
-- 기지 정보 구성 (Workspace > Bases > Base1~Base4)
-- ---------------------------------------------------------------------
local function buildBaseInfo(model, index)
	local info = {
		Index = index,
		Model = model,
		Owner = nil,
		Slots = {},
		SpawnPoint = model:FindFirstChild("SpawnPoint"),
		LaserDoor = model:FindFirstChild("LaserDoor"),
		LaserButton = model:FindFirstChild("LaserButton"),
		Sign = model:FindFirstChild("Sign"),
		Laser = { Active = false, ActiveUntil = 0, CooldownUntil = 0 },
	}

	local slotsFolder = model:FindFirstChild("Slots")
	for slotIndex = 1, GameConfig.PedestalsPerBase do
		local slotModel = slotsFolder and slotsFolder:FindFirstChild("Slot" .. slotIndex)
		local pedestal = slotModel and slotModel:FindFirstChild("Pedestal")
		local collectPad = slotModel and slotModel:FindFirstChild("CollectPad")
		if pedestal and collectPad then
			info.Slots[slotIndex] = {
				Index = slotIndex,
				BaseIndex = index,
				Model = slotModel,
				Pedestal = pedestal,
				CollectPad = collectPad,
				Egg = nil,
			}
		else
			warn(("[GameState] %s 의 Slot%d (Pedestal/CollectPad) 를 찾을 수 없습니다."):format(model.Name, slotIndex))
		end
	end

	model:SetAttribute("BaseIndex", index)
	model:SetAttribute("OwnerUserId", 0)
	model:SetAttribute("OwnerName", "")
	return info
end

function GameState.InitBases()
	if GameState.BaseCount > 0 then
		return
	end
	local basesFolder = Workspace:WaitForChild("Bases", 30)
	if not basesFolder then
		warn("[GameState] Workspace.Bases 폴더를 찾을 수 없습니다.")
		return
	end
	for index = 1, GameConfig.MaxPlayers do
		local model = basesFolder:WaitForChild("Base" .. index, 10)
		if model then
			GameState.Bases[index] = buildBaseInfo(model, index)
			GameState.BaseCount = index
		else
			warn(("[GameState] Base%d 를 찾을 수 없습니다."):format(index))
			break
		end
	end
end

-- ---------------------------------------------------------------------
-- 기지 간판
-- ---------------------------------------------------------------------
local SIGN_FACES = { Enum.NormalId.Front, Enum.NormalId.Back }

local function getSignLabel(sign, face)
	local guiName = "SignGui_" .. face.Name
	local gui = sign:FindFirstChild(guiName)
	if not gui then
		gui = Instance.new("SurfaceGui")
		gui.Name = guiName
		gui.Face = face
		gui.SizingMode = Enum.SurfaceGuiSizingMode.PixelsPerStud
		gui.PixelsPerStud = 40
		gui.LightInfluence = 0
		gui.Parent = sign

		local label = Instance.new("TextLabel")
		label.Name = "OwnerText"
		label.Size = UDim2.fromScale(1, 1)
		label.BackgroundTransparency = 1
		label.TextScaled = true
		label.Font = Enum.Font.GothamBlack
		label.TextStrokeTransparency = 0
		label.TextStrokeColor3 = Color3.fromRGB(0, 0, 0)
		label.Parent = gui

		local padding = Instance.new("UIPadding")
		padding.PaddingLeft = UDim.new(0.04, 0)
		padding.PaddingRight = UDim.new(0.04, 0)
		padding.PaddingTop = UDim.new(0.1, 0)
		padding.PaddingBottom = UDim.new(0.1, 0)
		padding.Parent = label
	end
	return gui:FindFirstChild("OwnerText")
end

function GameState.UpdateSign(base)
	if not base or not base.Sign then
		return
	end
	local text, color
	if base.Owner then
		text = base.Owner.DisplayName .. "의 기지"
		color = Color3.fromRGB(255, 220, 90)
	else
		text = ("빈 기지 #%d"):format(base.Index)
		color = Color3.fromRGB(200, 200, 200)
	end
	for _, face in ipairs(SIGN_FACES) do
		local label = getSignLabel(base.Sign, face)
		if label then
			label.Text = text
			label.TextColor3 = color
		end
	end
end

-- ---------------------------------------------------------------------
-- 기지 배정 / 해제
-- ---------------------------------------------------------------------
function GameState.GetBase(index)
	return GameState.Bases[index]
end

function GameState.GetBaseOfPlayer(player)
	local data = GameState.GetData(player)
	if data and data.BaseIndex then
		return GameState.Bases[data.BaseIndex]
	end
	return nil
end

function GameState.FindFreeBase()
	for index = 1, GameState.BaseCount do
		local base = GameState.Bases[index]
		if base and not base.Owner then
			return base
		end
	end
	return nil
end

function GameState.GetBaseSpawnCFrame(base)
	if base and base.SpawnPoint then
		return base.SpawnPoint.CFrame + Vector3.new(0, 3.5, 0)
	end
	return GameState.GetNeutralSpawnCFrame()
end

function GameState.GetNeutralSpawnCFrame()
	local map = Workspace:FindFirstChild("Map")
	local spawn = map and map:FindFirstChild("CenterSpawn")
	if spawn then
		return spawn.CFrame + Vector3.new(0, 4, 0)
	end
	return CFrame.new(0, 6, 0)
end

function GameState.AssignBase(player)
	local data = GameState.GetData(player)
	if not data then
		return nil
	end
	if data.BaseIndex then
		return GameState.Bases[data.BaseIndex]
	end
	local base = GameState.FindFreeBase()
	if not base then
		return nil
	end

	base.Owner = player
	base.Laser = { Active = false, ActiveUntil = 0, CooldownUntil = 0 }
	data.BaseIndex = base.Index

	base.Model:SetAttribute("OwnerUserId", player.UserId)
	base.Model:SetAttribute("OwnerName", player.DisplayName)
	player:SetAttribute("BaseIndex", base.Index)

	GameState.UpdateSign(base)
	GameState.Signals.BaseOwnerChanged:Fire(base.Index, player, false)
	return base
end

function GameState.ReleaseBase(base)
	if not base then
		return
	end
	local oldOwner = base.Owner

	GameState.ClearBaseEggs(base)

	base.Owner = nil
	base.Laser = { Active = false, ActiveUntil = 0, CooldownUntil = 0 }
	base.Model:SetAttribute("OwnerUserId", 0)
	base.Model:SetAttribute("OwnerName", "")

	if oldOwner then
		local data = GameState.GetData(oldOwner)
		if data and data.BaseIndex == base.Index then
			data.BaseIndex = nil
		end
		if oldOwner.Parent then
			oldOwner:SetAttribute("BaseIndex", 0)
		end
	end

	GameState.UpdateSign(base)
	GameState.Signals.BaseOwnerChanged:Fire(base.Index, false, oldOwner or false)
end

-- ---------------------------------------------------------------------
-- 알 레지스트리
-- 알 정보 필드:
--   Part, Tier, State("Wild"|"Carried"|"Placed"), Carrier, BaseIndex, SlotIndex,
--   HatchRemaining, Hatched, Stored, BlockedUserId, BlockedUntil
-- ---------------------------------------------------------------------
function GameState.RegisterEgg(egg, info)
	info.Part = egg
	GameState.Eggs[egg] = info
	return info
end

function GameState.GetEggInfo(egg)
	return GameState.Eggs[egg]
end

function GameState.GetSlot(baseIndex, slotIndex)
	local base = GameState.Bases[baseIndex]
	return base and base.Slots[slotIndex]
end

function GameState.DestroyEgg(egg)
	if not egg then
		return
	end
	local info = GameState.Eggs[egg]
	if info then
		if info.State == "Placed" and info.BaseIndex and info.SlotIndex then
			local slot = GameState.GetSlot(info.BaseIndex, info.SlotIndex)
			if slot and slot.Egg == egg then
				slot.Egg = nil
				GameState.Signals.SlotChanged:Fire(info.BaseIndex, info.SlotIndex)
			end
		end
		if info.Carrier then
			local carrierData = GameState.GetData(info.Carrier)
			if carrierData and carrierData.CarriedEgg == egg then
				carrierData.CarriedEgg = nil
				if info.Carrier.Parent then
					info.Carrier:SetAttribute("IsCarrying", false)
				end
				GameState.UpdateWalkSpeed(info.Carrier)
			end
		end
	end
	GameState.Eggs[egg] = nil
	if egg.Parent then
		egg:Destroy()
	end
end

function GameState.ClearBaseEggs(base)
	for _, slot in pairs(base.Slots) do
		if slot.Egg then
			GameState.DestroyEgg(slot.Egg)
		end
		slot.Egg = nil
	end
end

function GameState.IsCarrying(player)
	local data = GameState.GetData(player)
	return data ~= nil and data.CarriedEgg ~= nil
end

-- 모듈 로드 시 기지 정보 구성
GameState.InitBases()

return GameState
