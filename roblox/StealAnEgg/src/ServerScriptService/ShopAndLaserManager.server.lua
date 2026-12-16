-- =====================================================================
-- ShopAndLaserManager (Script)
-- 위치: ServerScriptService > ShopAndLaserManager
-- 상점 구매 서버 검증 + 기지 레이저 방어막 (주인만 통과)
-- =====================================================================

local Players = game:GetService("Players")
local PhysicsService = game:GetService("PhysicsService")
local ServerScriptService = game:GetService("ServerScriptService")

local GameState = require(ServerScriptService:WaitForChild("GameState"))
local Config = GameState.Config

-- =====================================================================
-- 1. 상점
-- =====================================================================
local purchaseLocks = {}

local function processPurchase(player, itemId)
	local data = GameState.GetData(player)
	if not data then
		return false, "플레이어 데이터를 불러오는 중입니다."
	end
	if typeof(itemId) ~= "string" then
		return false, "잘못된 요청입니다."
	end
	local item = Config.GetShopItem(itemId)
	if not item then
		return false, "존재하지 않는 상품입니다."
	end

	if item.Type == "Speed" then
		local upgrade = Config.SpeedUpgrade
		if data.SpeedLevel >= upgrade.MaxLevel then
			return false, "이미 최대 레벨입니다."
		end
		if not GameState.SpendCash(player, upgrade.Price) then
			return false, ("Cash가 부족합니다! (%d Cash 필요)"):format(upgrade.Price)
		end
		data.SpeedLevel += 1
		player:SetAttribute("SpeedLevel", data.SpeedLevel)
		GameState.UpdateWalkSpeed(player)
		return true, ("이동 속도 Lv.%d 달성! (기본 속도 %d)"):format(data.SpeedLevel, GameState.GetBaseSpeed(player))
	elseif item.Type == "Weapon" then
		local weapon = Config.GetWeapon(item.WeaponId)
		if not weapon then
			return false, "존재하지 않는 무기입니다."
		end
		if GameState.OwnsWeapon(player, weapon.Id) then
			return false, "이미 보유 중입니다."
		end
		if not GameState.SpendCash(player, weapon.Price) then
			return false, ("Cash가 부족합니다! (%s Cash 필요)"):format(Config.FormatNumber(weapon.Price))
		end
		GameState.GiveWeaponOwnership(player, weapon.Id)
		local refresh = GameState.Hooks.RefreshWeapons
		if refresh then
			refresh(player)
		end
		GameState.UpdateWalkSpeed(player)
		return true, weapon.DisplayName .. " 구매 완료!"
	end
	return false, "구매할 수 없는 상품입니다."
end

local shopRemote = GameState.GetRemote(Config.RemoteNames.ShopRequest)
shopRemote.OnServerInvoke = function(player, itemId)
	if purchaseLocks[player] then
		return { Success = false, Message = "처리 중입니다..." }
	end
	purchaseLocks[player] = true
	local ok, success, message = pcall(processPurchase, player, itemId)
	purchaseLocks[player] = nil
	if not ok then
		warn("[ShopAndLaserManager] 구매 오류: " .. tostring(success))
		return { Success = false, Message = "구매 중 오류가 발생했습니다." }
	end
	return { Success = success, Message = message }
end

Players.PlayerRemoving:Connect(function(player)
	purchaseLocks[player] = nil
end)

-- =====================================================================
-- 2. 레이저 방어막
-- =====================================================================
local INACTIVE_COLOR = Color3.fromRGB(255, 90, 90)
local ACTIVE_COLOR = Color3.fromRGB(255, 0, 0)

local function laserGroup(index)
	return "BaseLaser" .. index
end
local function ownerGroup(index)
	return "BaseOwner" .. index
end

-- 충돌 그룹: 레이저 i 는 주인 i 의 캐릭터와 충돌하지 않음
for index = 1, GameState.BaseCount do
	PhysicsService:RegisterCollisionGroup(laserGroup(index))
	PhysicsService:RegisterCollisionGroup(ownerGroup(index))
	PhysicsService:CollisionGroupSetCollidable(laserGroup(index), ownerGroup(index), false)
end

local function setCharacterGroup(character, groupName)
	if not character then
		return
	end
	for _, part in ipairs(character:GetDescendants()) do
		if part:IsA("BasePart") then
			part.CollisionGroup = groupName
		end
	end
end

local function groupForPlayer(player)
	local data = GameState.GetData(player)
	if data and data.BaseIndex then
		return ownerGroup(data.BaseIndex)
	end
	return "Default"
end

local characterConnections = {}

local function watchCharacter(player, character)
	if characterConnections[player] then
		characterConnections[player]:Disconnect()
	end
	setCharacterGroup(character, groupForPlayer(player))
	characterConnections[player] = character.DescendantAdded:Connect(function(part)
		if part:IsA("BasePart") then
			part.CollisionGroup = groupForPlayer(player)
		end
	end)
end

local function onPlayerAdded(player)
	player.CharacterAdded:Connect(function(character)
		GameState.WaitForData(player)
		watchCharacter(player, character)
	end)
	if player.Character then
		task.spawn(function()
			GameState.WaitForData(player)
			watchCharacter(player, player.Character)
		end)
	end
end

Players.PlayerAdded:Connect(onPlayerAdded)
for _, player in ipairs(Players:GetPlayers()) do
	onPlayerAdded(player)
end
Players.PlayerRemoving:Connect(function(player)
	if characterConnections[player] then
		characterConnections[player]:Disconnect()
		characterConnections[player] = nil
	end
end)

-- 레이저 외형
local function applyLaserVisual(base)
	local door = base.LaserDoor
	if not door then
		return
	end
	if base.Laser.Active then
		door.Color = ACTIVE_COLOR
		door.Transparency = 0.2
		door.CanCollide = true
	else
		door.Color = INACTIVE_COLOR
		door.Transparency = 0.8
		door.CanCollide = false
	end
end

-- 버튼 위 상태 표시
local function getStatusLabel(base)
	local button = base.LaserButton
	if not button then
		return nil
	end
	local gui = button:FindFirstChild("StatusGui")
	if not gui then
		gui = Instance.new("BillboardGui")
		gui.Name = "StatusGui"
		gui.Size = UDim2.fromOffset(260, 50)
		gui.StudsOffset = Vector3.new(0, button.Size.Y / 2 + 2, 0)
		gui.AlwaysOnTop = true
		gui.MaxDistance = 60
		gui.LightInfluence = 0
		gui.Parent = button

		local label = Instance.new("TextLabel")
		label.Name = "Status"
		label.Size = UDim2.fromScale(1, 1)
		label.BackgroundColor3 = Color3.fromRGB(20, 20, 25)
		label.BackgroundTransparency = 0.3
		label.Font = Enum.Font.GothamBold
		label.TextScaled = true
		label.TextColor3 = Color3.fromRGB(255, 255, 255)
		label.TextStrokeTransparency = 0.5
		label.Parent = gui

		local corner = Instance.new("UICorner")
		corner.CornerRadius = UDim.new(0, 8)
		corner.Parent = label
		local padding = Instance.new("UIPadding")
		padding.PaddingLeft = UDim.new(0, 8)
		padding.PaddingRight = UDim.new(0, 8)
		padding.PaddingTop = UDim.new(0, 4)
		padding.PaddingBottom = UDim.new(0, 4)
		padding.Parent = label
	end
	return gui:FindFirstChild("Status")
end

local function updateStatus(base)
	local label = getStatusLabel(base)
	if not label then
		return
	end
	local now = os.clock()
	local laser = base.Laser
	if not base.Owner then
		label.Text = "빈 기지"
		label.TextColor3 = Color3.fromRGB(180, 180, 180)
	elseif laser.Active then
		label.Text = ("방어막 작동 중: 남은 시간 %d초"):format(math.max(0, math.ceil(laser.ActiveUntil - now)))
		label.TextColor3 = Color3.fromRGB(255, 80, 80)
	elseif now < laser.CooldownUntil then
		label.Text = ("재충전 중: %d초"):format(math.ceil(laser.CooldownUntil - now))
		label.TextColor3 = Color3.fromRGB(255, 200, 80)
	else
		label.Text = ("방어막 가동 가능 - %d Cash"):format(Config.Laser.Cost)
		label.TextColor3 = Color3.fromRGB(120, 255, 140)
	end
end

local function activateLaser(player, base)
	if base.Owner ~= player then
		return
	end
	local _, _, root = GameState.GetCharacterParts(player)
	if not root or not base.LaserButton
		or (root.Position - base.LaserButton.Position).Magnitude > Config.Laser.PromptDistance + 6 then
		return
	end
	local laser = base.Laser
	local now = os.clock()
	if laser.Active then
		GameState.Notify(player, "방어막이 이미 작동 중입니다.", "Info")
		return
	end
	if now < laser.CooldownUntil then
		GameState.Notify(player, ("재충전 중입니다. %d초 후 사용 가능"):format(math.ceil(laser.CooldownUntil - now)), "Warning")
		return
	end
	if not GameState.SpendCash(player, Config.Laser.Cost) then
		GameState.Notify(player, ("Cash가 부족합니다! (%d Cash 필요)"):format(Config.Laser.Cost), "Error")
		return
	end
	laser.Active = true
	laser.ActiveUntil = now + Config.Laser.Duration
	applyLaserVisual(base)
	updateStatus(base)
	GameState.Notify(player, ("레이저 방어막 가동! %d초 동안 침입자를 차단합니다."):format(Config.Laser.Duration), "Success")
end

local function refreshLaserPrompt(base)
	local button = base.LaserButton
	if not button then
		return
	end
	local old = button:FindFirstChild("LaserPrompt")
	if old then
		old:Destroy()
	end
	local prompt = Instance.new("ProximityPrompt")
	prompt.Name = "LaserPrompt"
	prompt.ActionText = "방어막 가동"
	prompt.ObjectText = ("레이저 방어막 (%d Cash)"):format(Config.Laser.Cost)
	prompt.KeyboardKeyCode = Enum.KeyCode.E
	prompt.HoldDuration = 0
	prompt.RequiresLineOfSight = false
	prompt.MaxActivationDistance = Config.Laser.PromptDistance
	prompt:SetAttribute("OnlyUserId", base.Owner and base.Owner.UserId or 0)
	prompt.Triggered:Connect(function(player)
		activateLaser(player, base)
	end)
	prompt.Parent = button
end

-- 기지 주인 변경 시: 레이저 초기화 + 충돌 그룹 갱신
GameState.Signals.BaseOwnerChanged.Event:Connect(function(baseIndex, newOwner, oldOwner)
	local base = GameState.GetBase(baseIndex)
	if not base then
		return
	end
	applyLaserVisual(base)
	refreshLaserPrompt(base)
	updateStatus(base)
	if oldOwner and oldOwner.Parent and oldOwner.Character then
		setCharacterGroup(oldOwner.Character, groupForPlayer(oldOwner))
	end
	if newOwner and newOwner.Character then
		setCharacterGroup(newOwner.Character, ownerGroup(baseIndex))
	end
end)

-- 초기화
for index = 1, GameState.BaseCount do
	local base = GameState.Bases[index]
	if base.LaserDoor then
		base.LaserDoor.CollisionGroup = laserGroup(index)
		base.LaserDoor.Anchored = true
	end
	applyLaserVisual(base)
	refreshLaserPrompt(base)
	updateStatus(base)
end

-- 0.25초 루프: 만료 처리 + 표시 갱신
task.spawn(function()
	while true do
		task.wait(0.25)
		local now = os.clock()
		for index = 1, GameState.BaseCount do
			local base = GameState.Bases[index]
			local laser = base.Laser
			if laser.Active and now >= laser.ActiveUntil then
				laser.Active = false
				laser.CooldownUntil = now + Config.Laser.Cooldown
				applyLaserVisual(base)
				if base.Owner then
					GameState.Notify(base.Owner, "레이저 방어막이 꺼졌습니다. 재충전 중...", "Warning")
				end
			end
			updateStatus(base)
		end
	end
end)
