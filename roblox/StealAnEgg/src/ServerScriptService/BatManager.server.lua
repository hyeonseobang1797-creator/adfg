-- =====================================================================
-- BatManager (Script)
-- 위치: ServerScriptService > BatManager
-- 방망이 3종 생성/지급, 좌클릭 타격 판정, 넉백, 피격 시 알 강제 드롭,
-- 용암(Hazards) 즉사 처리
-- =====================================================================

local Players = game:GetService("Players")
local ServerScriptService = game:GetService("ServerScriptService")
local Workspace = game:GetService("Workspace")

local GameState = require(ServerScriptService:WaitForChild("GameState"))
local Config = GameState.Config

local GRIP_IDLE = CFrame.new(0, 0, -1.6)
local GRIP_SWING = CFrame.new(0, 0, -1.6) * CFrame.Angles(math.rad(-95), 0, 0)

-- ---------------------------------------------------------------------
-- 방망이 도구 생성 (기본 도형만 사용)
-- ---------------------------------------------------------------------
local function createBatTool(weaponId)
	local weapon = Config.GetWeapon(weaponId)
	local tool = Instance.new("Tool")
	tool.Name = weapon.DisplayName
	tool.ToolTip = ("넉백 파워 %d"):format(weapon.Knockback)
	tool.CanBeDropped = false
	tool.RequiresHandle = true
	tool.Grip = GRIP_IDLE
	tool:SetAttribute("IsBat", true)
	tool:SetAttribute("WeaponId", weaponId)

	-- 손잡이 (Z 축 방향으로 긴 막대)
	local handle = Instance.new("Part")
	handle.Name = "Handle"
	handle.Size = Vector3.new(0.45, 0.45, 4.4)
	handle.Color = weapon.Color
	handle.Material = weapon.Material
	handle.CanCollide = false
	handle.Massless = true
	handle.TopSurface = Enum.SurfaceType.Smooth
	handle.BottomSurface = Enum.SurfaceType.Smooth
	handle.Parent = tool

	-- 굵은 몸통
	local barrel = Instance.new("Part")
	barrel.Name = "Barrel"
	barrel.Shape = Enum.PartType.Cylinder
	barrel.Size = Vector3.new(2.6, 0.95, 0.95) -- 원기둥 축 = X
	barrel.Color = weapon.Color
	barrel.Material = weapon.Material
	barrel.CanCollide = false
	barrel.CanTouch = false
	barrel.Massless = true
	barrel.CFrame = handle.CFrame * CFrame.new(0, 0, 1.3) * CFrame.Angles(0, math.rad(90), 0)
	local barrelWeld = Instance.new("WeldConstraint")
	barrelWeld.Part0 = handle
	barrelWeld.Part1 = barrel
	barrelWeld.Parent = barrel
	barrel.Parent = tool

	-- 손잡이 테이프
	local grip = Instance.new("Part")
	grip.Name = "GripTape"
	grip.Size = Vector3.new(0.55, 0.55, 1.2)
	grip.Color = Color3.fromRGB(30, 30, 30)
	grip.Material = Enum.Material.Fabric
	grip.CanCollide = false
	grip.CanTouch = false
	grip.Massless = true
	grip.CFrame = handle.CFrame * CFrame.new(0, 0, -1.6)
	local gripWeld = Instance.new("WeldConstraint")
	gripWeld.Part0 = handle
	gripWeld.Part1 = grip
	gripWeld.Parent = grip
	grip.Parent = tool

	if weaponId == "GoldenBat" then
		local light = Instance.new("PointLight")
		light.Color = weapon.Color
		light.Brightness = 1
		light.Range = 8
		light.Parent = barrel
		local sparkles = Instance.new("Sparkles")
		sparkles.SparkleColor = weapon.Color
		sparkles.Parent = barrel
	end

	local swingSound = Instance.new("Sound")
	swingSound.Name = "SwingSound"
	swingSound.SoundId = "rbxasset://sounds/swordslash.wav"
	swingSound.Volume = 0.7
	swingSound.Parent = handle

	local hitSound = Instance.new("Sound")
	hitSound.Name = "HitSound"
	hitSound.SoundId = "rbxasset://sounds/swordlunge.wav"
	hitSound.Volume = 1
	hitSound.Parent = handle

	return tool
end

-- ---------------------------------------------------------------------
-- 타격 판정
-- ---------------------------------------------------------------------
local function findTarget(attacker, root)
	local look = root.CFrame.LookVector
	local flatLook = Vector3.new(look.X, 0, look.Z)
	if flatLook.Magnitude < 0.01 then
		return nil
	end
	flatLook = flatLook.Unit

	local best, bestDistance = nil, math.huge
	for _, other in ipairs(Players:GetPlayers()) do
		if other ~= attacker then
			local _, humanoid, otherRoot = GameState.GetCharacterParts(other)
			if humanoid and otherRoot then
				local offset = otherRoot.Position - root.Position
				local distance = offset.Magnitude
				local flat = Vector3.new(offset.X, 0, offset.Z)
				if distance <= Config.Bat.Range then
					local dot = flat.Magnitude > 0.01 and flat.Unit:Dot(flatLook) or 1
					if dot >= Config.Bat.FrontDot and distance < bestDistance then
						best, bestDistance = other, distance
					end
				end
			end
		end
	end
	return best, flatLook
end

local function applyKnockback(victim, direction, power)
	local _, humanoid, victimRoot = GameState.GetCharacterParts(victim)
	if not humanoid then
		return
	end
	local upward = math.max(Config.Bat.UpwardMin, power * Config.Bat.UpwardRatio)
	local velocity = direction * power + Vector3.new(0, upward, 0)

	-- 캐릭터 물리는 클라이언트 소유이므로 피격자 클라이언트에서 적용 (6단계 ClientUI)
	local remote = GameState.GetRemote(Config.RemoteNames.Knockback)
	if remote then
		remote:FireClient(victim, velocity, Config.Bat.StunTime)
	end
	-- 서버 측에서도 한 번 적용 (소유권이 서버에 있을 때 대비)
	victimRoot.AssemblyLinearVelocity = velocity
end

local function onSwing(player, tool)
	local data = GameState.GetData(player)
	local _, _, root = GameState.GetCharacterParts(player)
	if not data or not root then
		return
	end
	local now = os.clock()
	if now - data.LastSwing < Config.Bat.Cooldown then
		return
	end
	data.LastSwing = now

	local weaponId = tool:GetAttribute("WeaponId")
	local weapon = Config.GetWeapon(weaponId) or Config.Weapons.WoodenBat
	-- 서버 기준 보유 여부 재확인
	if not GameState.OwnsWeapon(player, weapon.Id) then
		weapon = Config.Weapons.WoodenBat
	end

	local handle = tool:FindFirstChild("Handle")
	local swingSound = handle and handle:FindFirstChild("SwingSound")
	if swingSound then
		swingSound:Play()
	end

	-- 휘두르기 연출
	tool.Grip = GRIP_SWING
	task.delay(Config.Bat.SwingTime, function()
		if tool.Parent then
			tool.Grip = GRIP_IDLE
		end
	end)

	local target, direction = findTarget(player, root)
	if not target then
		return
	end

	local hitSound = handle and handle:FindFirstChild("HitSound")
	if hitSound then
		hitSound:Play()
	end

	-- 알을 들고 있었다면 먼저 그 자리에 떨어뜨림
	local dropHook = GameState.Hooks.DropCarriedEgg
	if dropHook and GameState.IsCarrying(target) then
		dropHook(target, "Hit")
	end

	applyKnockback(target, direction, weapon.Knockback)
	GameState.Notify(target, player.DisplayName .. "님의 " .. weapon.DisplayName .. "에 맞았습니다!", "Warning")
end

-- ---------------------------------------------------------------------
-- 지급
-- ---------------------------------------------------------------------
local function removeBats(container)
	if not container then
		return
	end
	for _, child in ipairs(container:GetChildren()) do
		if child:IsA("Tool") and child:GetAttribute("IsBat") then
			child:Destroy()
		end
	end
end

local function giveBestBat(player)
	if not player.Parent or not GameState.GetData(player) then
		return
	end
	local backpack = player:FindFirstChildOfClass("Backpack") or player:WaitForChild("Backpack", 5)
	if not backpack then
		return
	end
	local character = player.Character
	local wasEquipped = character and character:FindFirstChildOfClass("Tool") ~= nil
		and character:FindFirstChildOfClass("Tool"):GetAttribute("IsBat") == true

	removeBats(backpack)
	removeBats(character)

	local tool = createBatTool(GameState.GetBestWeaponId(player))
	tool.Activated:Connect(function()
		onSwing(player, tool)
	end)
	tool.Parent = backpack

	if wasEquipped and character then
		local humanoid = character:FindFirstChildOfClass("Humanoid")
		if humanoid then
			humanoid:EquipTool(tool)
		end
	end
end
GameState.Hooks.RefreshWeapons = giveBestBat

local function onPlayerAdded(player)
	GameState.WaitForData(player)
	player.CharacterAdded:Connect(function()
		task.wait(0.2)
		giveBestBat(player)
	end)
	if player.Character then
		giveBestBat(player)
	end
end

Players.PlayerAdded:Connect(onPlayerAdded)
for _, player in ipairs(Players:GetPlayers()) do
	task.spawn(onPlayerAdded, player)
end

-- ---------------------------------------------------------------------
-- 용암 (Workspace > Map > Hazards 안의 파트에 닿으면 사망)
-- ---------------------------------------------------------------------
local mapFolder = Workspace:WaitForChild("Map", 30)
local hazards = mapFolder and mapFolder:FindFirstChild("Hazards")

local function connectHazard(part)
	if not part:IsA("BasePart") then
		return
	end
	part.Touched:Connect(function(hit)
		local character = hit:FindFirstAncestorOfClass("Model")
		local humanoid = character and character:FindFirstChildOfClass("Humanoid")
		if humanoid and humanoid.Health > 0 and Players:GetPlayerFromCharacter(character) then
			humanoid.Health = 0
		end
	end)
end

if hazards then
	for _, part in ipairs(hazards:GetDescendants()) do
		connectHazard(part)
	end
	hazards.DescendantAdded:Connect(connectHazard)
end
