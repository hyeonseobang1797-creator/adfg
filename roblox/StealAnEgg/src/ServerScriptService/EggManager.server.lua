-- =====================================================================
-- EggManager (Script)
-- 위치: ServerScriptService > EggManager
-- 중앙 알 스폰, 줍기(머리 위 운반), 거치대 배치, 남의 알 훔치기,
-- 사망/피격/퇴장/낙사 시 드롭 처리
-- =====================================================================

local Players = game:GetService("Players")
local RunService = game:GetService("RunService")
local ServerScriptService = game:GetService("ServerScriptService")
local TweenService = game:GetService("TweenService")
local Workspace = game:GetService("Workspace")

local GameState = require(ServerScriptService:WaitForChild("GameState"))
local Config = GameState.Config

local rng = Random.new()

-- ---------------------------------------------------------------------
-- 폴더 준비
-- ---------------------------------------------------------------------
local function getFolder(name)
	local folder = Workspace:FindFirstChild(name)
	if not folder then
		folder = Instance.new("Folder")
		folder.Name = name
		folder.Parent = Workspace
	end
	return folder
end

local wildFolder = getFolder("WildEggs")
local carriedFolder = getFolder("CarriedEggs")
local mapFolder = Workspace:WaitForChild("Map", 30)
local spawnZone = mapFolder and mapFolder:WaitForChild("EggSpawnZone", 10)

-- ---------------------------------------------------------------------
-- 알 표시(BillboardGui)
-- ---------------------------------------------------------------------
local function makeLabel(parent, name, order, height, font, color)
	local label = Instance.new("TextLabel")
	label.Name = name
	label.LayoutOrder = order
	label.Size = UDim2.new(1, 0, height, 0)
	label.BackgroundTransparency = 1
	label.Font = font
	label.TextScaled = true
	label.TextColor3 = color
	label.TextStrokeTransparency = 0.2
	label.TextStrokeColor3 = Color3.fromRGB(0, 0, 0)
	label.Text = ""
	label.Parent = parent
	return label
end

local function createBillboard(egg, tier)
	local gui = Instance.new("BillboardGui")
	gui.Name = "InfoGui"
	gui.Size = UDim2.fromOffset(220, 78)
	gui.StudsOffset = Vector3.new(0, tier.Size.Y / 2 + 1.8, 0)
	gui.AlwaysOnTop = true
	gui.MaxDistance = 70
	gui.LightInfluence = 0
	gui.ResetOnSpawn = false

	local layout = Instance.new("UIListLayout")
	layout.SortOrder = Enum.SortOrder.LayoutOrder
	layout.HorizontalAlignment = Enum.HorizontalAlignment.Center
	layout.Parent = gui

	makeLabel(gui, "Title", 1, 0.4, Enum.Font.GothamBlack, tier.TextColor)
	makeLabel(gui, "Income", 2, 0.28, Enum.Font.GothamBold, Color3.fromRGB(255, 230, 90))
	makeLabel(gui, "Status", 3, 0.32, Enum.Font.GothamBold, Color3.fromRGB(255, 255, 255))

	gui.Parent = egg
	return gui
end

local function refreshEggDisplay(egg)
	local info = GameState.GetEggInfo(egg)
	local gui = egg and egg:FindFirstChild("InfoGui")
	if not info or not gui then
		return
	end
	local tier = Config.GetEggTier(info.Tier)
	local title, income, status = gui:FindFirstChild("Title"), gui:FindFirstChild("Income"), gui:FindFirstChild("Status")

	gui.StudsOffset = Vector3.new(0, egg.Size.Y / 2 + 1.8, 0)
	if title then
		title.Text = info.Hatched and ("★ " .. tier.PetName .. " ★") or tier.DisplayName
	end
	if income then
		income.Text = ("초당 +%s Cash"):format(Config.FormatNumber(tier.IncomePerSecond))
	end
	if status then
		if info.State == "Carried" then
			status.Text = (info.Carrier and info.Carrier.DisplayName or "누군가") .. " 운반 중!"
			status.TextColor3 = Color3.fromRGB(255, 140, 140)
		elseif info.State == "Placed" then
			if info.Hatched then
				status.Text = ("누적 수익: %s Cash"):format(Config.FormatNumber(info.Stored or 0))
				status.TextColor3 = Color3.fromRGB(120, 255, 140)
			else
				status.Text = ("부화 중... %d초"):format(math.max(0, math.ceil(info.HatchRemaining or 0)))
				status.TextColor3 = Color3.fromRGB(255, 255, 255)
			end
		else
			status.Text = info.Hatched and "주인 없는 펫 - 주워 가세요!" or "주인 없음 - 주워 가세요!"
			status.TextColor3 = Color3.fromRGB(220, 220, 220)
		end
	end
end
GameState.Hooks.RefreshEggDisplay = refreshEggDisplay

-- ---------------------------------------------------------------------
-- 알 생성
-- ---------------------------------------------------------------------
local onEggPromptTriggered -- 아래에서 정의

local function createEggPart(tierId)
	local tier = Config.GetEggTier(tierId)
	local egg = Instance.new("Part")
	egg.Name = "Egg_" .. tierId
	egg.Size = tier.Size
	egg.Color = tier.Color
	egg.Material = tier.Material
	egg.Transparency = tier.Transparency
	egg.Reflectance = tier.Reflectance
	egg.Anchored = true
	egg.CanCollide = false
	egg.CanTouch = false
	egg.CastShadow = true
	egg.TopSurface = Enum.SurfaceType.Smooth
	egg.BottomSurface = Enum.SurfaceType.Smooth
	egg:SetAttribute("Tier", tierId)

	local mesh = Instance.new("SpecialMesh")
	mesh.Name = "EggMesh"
	mesh.MeshType = Enum.MeshType.Sphere
	mesh.Parent = egg

	if tier.Glow then
		local light = Instance.new("PointLight")
		light.Name = "Glow"
		light.Color = tier.Color
		light.Brightness = 2
		light.Range = 12
		light.Parent = egg
	end

	createBillboard(egg, tier)
	return egg
end

-- 상태별 프롬프트 (서버는 Enabled 를 건드리지 않고 매번 새로 만든다)
local function setEggPrompt(egg, mode)
	local old = egg:FindFirstChild("EggPrompt")
	if old then
		old:Destroy()
	end
	if mode == nil then
		return
	end
	local info = GameState.GetEggInfo(egg)
	local tier = Config.GetEggTier(info.Tier)

	local prompt = Instance.new("ProximityPrompt")
	prompt.Name = "EggPrompt"
	prompt.KeyboardKeyCode = Enum.KeyCode.E
	prompt.RequiresLineOfSight = false
	prompt.MaxActivationDistance = Config.PromptMaxDistance
	prompt.ObjectText = info.Hatched and tier.PetName or tier.DisplayName
	if mode == "Pickup" then
		prompt.ActionText = "줍기"
		prompt.HoldDuration = Config.PickupHoldDuration
	else
		prompt.ActionText = "훔치기"
		prompt.HoldDuration = Config.StealHoldDuration
		local base = info.BaseIndex and GameState.GetBase(info.BaseIndex)
		prompt:SetAttribute("HideUserId", base and base.Owner and base.Owner.UserId or 0)
	end
	prompt:SetAttribute("Mode", mode)
	prompt.Triggered:Connect(function(player)
		onEggPromptTriggered(player, egg, prompt)
	end)
	prompt.Parent = egg
end

local function watchEggRemoval(egg)
	egg.AncestryChanged:Connect(function()
		if not egg:IsDescendantOf(game) and GameState.GetEggInfo(egg) then
			GameState.DestroyEgg(egg)
		end
	end)
end

local function countWildEggs()
	local count = 0
	for _, info in pairs(GameState.Eggs) do
		if info.State == "Wild" then
			count += 1
		end
	end
	return count
end

local function randomSpawnZonePoint()
	if spawnZone then
		local half = spawnZone.Size / 2 - Vector3.new(3, 0, 3)
		local offset = Vector3.new(rng:NextNumber(-half.X, half.X), 0, rng:NextNumber(-half.Z, half.Z))
		return spawnZone.Position + offset + Vector3.new(0, spawnZone.Size.Y / 2, 0)
	end
	return Vector3.new(rng:NextNumber(-25, 25), 0, rng:NextNumber(-25, 25))
end

local function spawnWildEgg()
	local tierId = Config.RollEggTier(rng)
	local tier = Config.GetEggTier(tierId)
	local egg = createEggPart(tierId)

	GameState.RegisterEgg(egg, {
		Tier = tierId,
		State = "Wild",
		Carrier = nil,
		BaseIndex = nil,
		SlotIndex = nil,
		HatchRemaining = tier.HatchTime,
		Hatched = false,
		Stored = 0,
		BlockedUserId = 0,
		BlockedUntil = 0,
	})

	local ground = randomSpawnZonePoint()
	local finalCFrame = CFrame.new(ground + Vector3.new(0, tier.Size.Y / 2, 0))
		* CFrame.Angles(0, rng:NextNumber(0, math.pi * 2), 0)
	egg.CFrame = finalCFrame + Vector3.new(0, 45, 0)
	egg.Parent = wildFolder
	watchEggRemoval(egg)
	setEggPrompt(egg, "Pickup")
	refreshEggDisplay(egg)

	TweenService:Create(egg, TweenInfo.new(1.2, Enum.EasingStyle.Bounce, Enum.EasingDirection.Out), {
		CFrame = finalCFrame,
	}):Play()
end

-- ---------------------------------------------------------------------
-- 운반 / 드롭
-- ---------------------------------------------------------------------
local function setCarrying(player, egg)
	local data = GameState.GetData(player)
	if data then
		data.CarriedEgg = egg
	end
	if player.Parent then
		player:SetAttribute("IsCarrying", egg ~= nil)
	end
	GameState.UpdateWalkSpeed(player)
end

local function attachEggToPlayer(player, egg, root)
	local info = GameState.GetEggInfo(egg)
	setEggPrompt(egg, nil)

	egg.Anchored = true
	egg.Parent = carriedFolder
	egg.CFrame = root.CFrame * CFrame.new(0, Config.CarryHeightOffset + egg.Size.Y / 2 - 1.5, 0)

	for _, descendant in ipairs(egg:GetDescendants()) do
		if descendant:IsA("BasePart") then
			descendant.Massless = true
			descendant.CanCollide = false
		end
	end
	egg.Massless = true

	local weld = Instance.new("WeldConstraint")
	weld.Name = "CarryWeld"
	weld.Part0 = root
	weld.Part1 = egg
	weld.Parent = egg
	egg.Anchored = false

	info.State = "Carried"
	info.Carrier = player
	info.BaseIndex = nil
	info.SlotIndex = nil
	setCarrying(player, egg)
	refreshEggDisplay(egg)
end

local function findGroundPosition(origin, egg)
	local params = RaycastParams.new()
	params.FilterType = Enum.RaycastFilterType.Exclude
	params.RespectCanCollide = true
	local exclude = { wildFolder, carriedFolder }
	for _, player in ipairs(Players:GetPlayers()) do
		if player.Character then
			table.insert(exclude, player.Character)
		end
	end
	params.FilterDescendantsInstances = exclude

	local result = Workspace:Raycast(origin + Vector3.new(0, 3, 0), Vector3.new(0, -80, 0), params)
	if result and result.Position.Y > Config.FallDeathY then
		return result.Position + Vector3.new(0, egg.Size.Y / 2, 0)
	end
	return nil
end

local function dropCarriedEgg(player, reason)
	local data = GameState.GetData(player)
	local egg = data and data.CarriedEgg
	if not egg then
		return
	end
	local info = GameState.GetEggInfo(egg)
	setCarrying(player, nil)
	if not info or not egg.Parent then
		GameState.DestroyEgg(egg)
		return
	end

	local weld = egg:FindFirstChild("CarryWeld")
	if weld then
		weld:Destroy()
	end
	egg.Anchored = true

	local character = player.Character
	local root = character and character:FindFirstChild("HumanoidRootPart")
	local position = nil
	if root and root.Position.Y > Config.FallDeathY then
		position = findGroundPosition(root.Position, egg)
	end
	if not position then
		position = randomSpawnZonePoint() + Vector3.new(0, egg.Size.Y / 2, 0)
	end

	egg.CFrame = CFrame.new(position) * CFrame.Angles(0, rng:NextNumber(0, math.pi * 2), 0)
	egg.Parent = wildFolder

	info.State = "Wild"
	info.Carrier = nil
	info.BaseIndex = nil
	info.SlotIndex = nil
	info.Stored = 0
	info.BlockedUserId = player.UserId
	info.BlockedUntil = os.clock() + Config.DropRepickCooldown

	setEggPrompt(egg, "Pickup")
	refreshEggDisplay(egg)

	if reason == "Hit" then
		GameState.Notify(player, "공격을 받아 알을 떨어뜨렸습니다!", "Warning")
	elseif reason == "Death" or reason == "Fall" then
		GameState.Notify(player, "쓰러지면서 알을 떨어뜨렸습니다!", "Warning")
	end
end
GameState.Hooks.DropCarriedEgg = dropCarriedEgg

-- ---------------------------------------------------------------------
-- 프롬프트 처리 (줍기 / 훔치기)
-- ---------------------------------------------------------------------
local function isNear(root, part, extra)
	return (root.Position - part.Position).Magnitude <= Config.PromptMaxDistance + (extra or 6)
end

local function tryPickup(player, egg, info, root)
	if info.BlockedUserId == player.UserId and os.clock() < info.BlockedUntil then
		GameState.Notify(player, "방금 떨어뜨린 알은 잠시 후에 주울 수 있습니다.", "Warning")
		return
	end
	attachEggToPlayer(player, egg, root)
	local tier = Config.GetEggTier(info.Tier)
	GameState.Notify(player, tier.DisplayName .. "을(를) 주웠습니다! 기지의 거치대로 가져가세요.", "Info")
end

local function trySteal(player, egg, info, root)
	local base = GameState.GetBase(info.BaseIndex)
	local slot = GameState.GetSlot(info.BaseIndex, info.SlotIndex)
	if not base or not slot or slot.Egg ~= egg then
		return
	end
	local tier = Config.GetEggTier(info.Tier)
	local owner = base.Owner

	-- 기지 주인이 자기 알을 집는 경우: 누적 수익을 먼저 받고 회수
	if owner == player then
		if (info.Stored or 0) > 0 then
			GameState.AddCash(player, info.Stored)
		end
		info.Stored = 0
		slot.Egg = nil
		GameState.Signals.SlotChanged:Fire(base.Index, slot.Index)
		attachEggToPlayer(player, egg, root)
		return
	end

	if base.Laser and base.Laser.Active then
		GameState.Notify(player, "레이저 방어막이 켜져 있어 훔칠 수 없습니다!", "Error")
		return
	end

	-- 미수령 코인 증발 + 거치대에서 분리
	info.Stored = 0
	slot.Egg = nil
	GameState.Signals.SlotChanged:Fire(base.Index, slot.Index)
	attachEggToPlayer(player, egg, root)

	GameState.AddSteals(player, tier.StealValue)
	GameState.Notify(
		player,
		("%s 훔치기 성공! +%d Steals - 빨리 기지로 도망치세요!"):format(info.Hatched and tier.PetName or tier.DisplayName, tier.StealValue),
		"Success"
	)

	if owner and owner.Parent then
		local alert = GameState.GetRemote(Config.RemoteNames.StealAlert)
		if alert then
			alert:FireClient(owner, player.DisplayName, tier.DisplayName)
		end
	end
end

onEggPromptTriggered = function(player, egg, prompt)
	local info = GameState.GetEggInfo(egg)
	if not info or not egg.Parent or egg:FindFirstChild("EggPrompt") ~= prompt then
		return
	end
	local _, _, root = GameState.GetCharacterParts(player)
	local data = GameState.GetData(player)
	if not root or not data then
		return
	end
	if data.CarriedEgg then
		GameState.Notify(player, "이미 알을 들고 있습니다. 한 번에 1개만 들 수 있어요!", "Warning")
		return
	end
	if not isNear(root, egg) then
		return
	end

	if info.State == "Wild" then
		tryPickup(player, egg, info, root)
	elseif info.State == "Placed" then
		trySteal(player, egg, info, root)
	end
end

-- ---------------------------------------------------------------------
-- 거치대에 놓기
-- ---------------------------------------------------------------------
local function placeEgg(player, base, slot)
	local data = GameState.GetData(player)
	local egg = data and data.CarriedEgg
	if not egg then
		GameState.Notify(player, "들고 있는 알이 없습니다. 알을 먼저 주워 오세요!", "Warning")
		return
	end
	if base.Owner ~= player then
		return
	end
	if slot.Egg then
		GameState.Notify(player, "이 거치대는 이미 사용 중입니다.", "Warning")
		return
	end
	local _, _, root = GameState.GetCharacterParts(player)
	if not root or not isNear(root, slot.Pedestal) then
		return
	end
	local info = GameState.GetEggInfo(egg)
	if not info then
		setCarrying(player, nil)
		return
	end

	local weld = egg:FindFirstChild("CarryWeld")
	if weld then
		weld:Destroy()
	end
	egg.Anchored = true
	local pedestal = slot.Pedestal
	egg.CFrame = pedestal.CFrame * CFrame.new(0, pedestal.Size.Y / 2 + egg.Size.Y / 2, 0)
	egg.Parent = slot.Model

	info.State = "Placed"
	info.Carrier = nil
	info.BaseIndex = base.Index
	info.SlotIndex = slot.Index
	info.Stored = 0
	if info.HatchRemaining == nil then
		info.HatchRemaining = Config.GetEggTier(info.Tier).HatchTime
	end
	slot.Egg = egg

	setCarrying(player, nil)
	setEggPrompt(egg, "Steal")
	refreshEggDisplay(egg)
	GameState.Signals.SlotChanged:Fire(base.Index, slot.Index)

	if info.Hatched then
		GameState.Notify(player, "펫을 거치했습니다! 바로 코인을 생산합니다.", "Success")
	else
		GameState.Notify(player, ("알을 거치했습니다! 부화까지 %d초"):format(math.ceil(info.HatchRemaining)), "Success")
	end
end

local function refreshPedestalPrompt(base, slot)
	local pedestal = slot.Pedestal
	local old = pedestal:FindFirstChild("PlacePrompt")
	if old then
		old:Destroy()
	end
	if slot.Egg then
		return
	end
	local prompt = Instance.new("ProximityPrompt")
	prompt.Name = "PlacePrompt"
	prompt.ActionText = "알 놓기"
	prompt.ObjectText = ("거치대 %d"):format(slot.Index)
	prompt.KeyboardKeyCode = Enum.KeyCode.E
	prompt.HoldDuration = Config.PlaceHoldDuration
	prompt.RequiresLineOfSight = false
	prompt.MaxActivationDistance = Config.PromptMaxDistance
	prompt:SetAttribute("OnlyUserId", base.Owner and base.Owner.UserId or 0)
	prompt.Triggered:Connect(function(player)
		placeEgg(player, base, slot)
	end)
	prompt.Parent = pedestal
end

local function refreshBasePrompts(baseIndex)
	local base = GameState.GetBase(baseIndex)
	if not base then
		return
	end
	for _, slot in pairs(base.Slots) do
		refreshPedestalPrompt(base, slot)
		if slot.Egg then
			setEggPrompt(slot.Egg, "Steal")
		end
	end
end

GameState.Signals.BaseOwnerChanged.Event:Connect(function(baseIndex)
	refreshBasePrompts(baseIndex)
end)

GameState.Signals.SlotChanged.Event:Connect(function(baseIndex, slotIndex)
	local base = GameState.GetBase(baseIndex)
	local slot = base and base.Slots[slotIndex]
	if slot then
		refreshPedestalPrompt(base, slot)
	end
end)

for index = 1, GameState.BaseCount do
	refreshBasePrompts(index)
end

-- ---------------------------------------------------------------------
-- 사망 / 리스폰 / 퇴장 연결
-- ---------------------------------------------------------------------
local function onCharacterAdded(player, character)
	local humanoid = character:WaitForChild("Humanoid", 10)
	if not humanoid then
		return
	end
	humanoid.Died:Connect(function()
		dropCarriedEgg(player, "Death")
	end)
end

local function onPlayerAdded(player)
	player.CharacterAdded:Connect(function(character)
		onCharacterAdded(player, character)
	end)
	player.CharacterRemoving:Connect(function()
		dropCarriedEgg(player, "Death")
	end)
	if player.Character then
		task.spawn(onCharacterAdded, player, player.Character)
	end
end

Players.PlayerAdded:Connect(onPlayerAdded)
for _, player in ipairs(Players:GetPlayers()) do
	onPlayerAdded(player)
end

-- 낙사 감시: 알을 든 채 맵 밖으로 떨어지면 알은 스폰 구역으로 돌아가고 캐릭터는 사망
RunService.Heartbeat:Connect(function()
	for player, data in pairs(GameState.PlayerData) do
		if data.CarriedEgg then
			local character = player.Character
			local root = character and character:FindFirstChild("HumanoidRootPart")
			local humanoid = character and character:FindFirstChildOfClass("Humanoid")
			if root and root.Position.Y < Config.FallDeathY then
				dropCarriedEgg(player, "Fall")
				if humanoid then
					humanoid.Health = 0
				end
			end
		end
	end
end)

-- ---------------------------------------------------------------------
-- 중앙 스폰 루프
-- ---------------------------------------------------------------------
task.spawn(function()
	task.wait(1)
	for _ = 1, 3 do
		spawnWildEgg()
	end
	while true do
		task.wait(Config.EggSpawnInterval)
		if countWildEggs() < Config.MaxWildEggs then
			local ok, err = pcall(spawnWildEgg)
			if not ok then
				warn("[EggManager] 알 스폰 오류: " .. tostring(err))
			end
		end
	end
end)
