-- =====================================================================
-- HatchManager (Script)
-- 위치: ServerScriptService > HatchManager
-- 부화 카운트다운, 펫 진화 연출, 초당 수익 누적, 초록 발판 코인 수령
-- =====================================================================

local Players = game:GetService("Players")
local ServerScriptService = game:GetService("ServerScriptService")
local TweenService = game:GetService("TweenService")

local GameState = require(ServerScriptService:WaitForChild("GameState"))
local Config = GameState.Config

local function refreshDisplay(egg)
	local hook = GameState.Hooks.RefreshEggDisplay
	if hook then
		hook(egg)
	end
end

-- ---------------------------------------------------------------------
-- 펫 장식 (외부 에셋 없이 기본 도형 조합)
-- ---------------------------------------------------------------------
local function addDecoration(egg, name, size, offset, color, material, shape)
	local part = Instance.new("Part")
	part.Name = name
	part.Size = size
	part.Color = color
	part.Material = material or Enum.Material.SmoothPlastic
	part.Shape = shape or Enum.PartType.Block
	part.Anchored = false
	part.CanCollide = false
	part.CanTouch = false
	part.CanQuery = false
	part.Massless = true
	part.TopSurface = Enum.SurfaceType.Smooth
	part.BottomSurface = Enum.SurfaceType.Smooth
	part.CFrame = egg.CFrame * offset

	local weld = Instance.new("WeldConstraint")
	weld.Part0 = egg
	weld.Part1 = part
	weld.Parent = part
	part.Parent = egg
	return part
end

local function applyPetVisual(egg, tier)
	if egg:FindFirstChild("PetMarker") then
		return
	end
	-- 1) 크기 키우기 (바닥면 높이 유지)
	local oldSize = egg.Size
	local newSize = oldSize * Config.Hatch.GrowScale
	local wasAnchored = egg.Anchored
	egg.Anchored = true
	egg.Size = newSize
	egg.CFrame = egg.CFrame * CFrame.new(0, (newSize.Y - oldSize.Y) / 2, 0)

	local half = newSize / 2
	local black = Color3.fromRGB(20, 20, 20)
	local gold = Color3.fromRGB(255, 205, 50)

	-- 2) 눈 + 부리 (정면 = -Z)
	addDecoration(egg, "EyeL", Vector3.new(0.45, 0.45, 0.45), CFrame.new(-half.X * 0.35, half.Y * 0.25, -half.Z * 0.88), black, nil, Enum.PartType.Ball)
	addDecoration(egg, "EyeR", Vector3.new(0.45, 0.45, 0.45), CFrame.new(half.X * 0.35, half.Y * 0.25, -half.Z * 0.88), black, nil, Enum.PartType.Ball)
	addDecoration(egg, "Beak", Vector3.new(0.5, 0.35, 0.5), CFrame.new(0, half.Y * 0.05, -half.Z * 0.98), Color3.fromRGB(255, 150, 40))

	-- 3) 왕관 (링 + 뿔 4개 + 보석)
	local crownY = half.Y * 0.92
	addDecoration(egg, "CrownRing", Vector3.new(0.5, half.X * 1.1, half.X * 1.1), CFrame.new(0, crownY, 0) * CFrame.Angles(0, 0, math.rad(90)), gold, Enum.Material.Foil, Enum.PartType.Cylinder)
	for i = 0, 3 do
		local angle = i * math.pi / 2
		local radius = half.X * 0.45
		addDecoration(egg, "CrownSpike" .. i, Vector3.new(0.35, 0.8, 0.35),
			CFrame.new(math.cos(angle) * radius, crownY + 0.55, math.sin(angle) * radius), gold, Enum.Material.Foil)
	end
	addDecoration(egg, "CrownGem", Vector3.new(0.45, 0.45, 0.45), CFrame.new(0, crownY + 0.5, 0), Color3.fromRGB(255, 60, 90), Enum.Material.Neon, Enum.PartType.Ball)

	-- 4) 반짝이는 파티클
	local attachment = Instance.new("Attachment")
	attachment.Name = "PetFxAttachment"
	attachment.Parent = egg

	local sparkle = Instance.new("ParticleEmitter")
	sparkle.Name = "PetSparkle"
	sparkle.Color = ColorSequence.new(tier.Color, Color3.fromRGB(255, 255, 255))
	sparkle.LightEmission = 1
	sparkle.Size = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0.5), NumberSequenceKeypoint.new(1, 0) })
	sparkle.Transparency = NumberSequence.new({ NumberSequenceKeypoint.new(0, 0), NumberSequenceKeypoint.new(1, 1) })
	sparkle.Lifetime = NumberRange.new(0.8, 1.4)
	sparkle.Speed = NumberRange.new(2, 5)
	sparkle.SpreadAngle = Vector2.new(180, 180)
	sparkle.Rate = 8
	sparkle.Parent = attachment
	sparkle:Emit(45)

	local sparkles = Instance.new("Sparkles")
	sparkles.SparkleColor = tier.Color
	sparkles.Parent = egg

	if not egg:FindFirstChild("Glow") then
		local light = Instance.new("PointLight")
		light.Name = "Glow"
		light.Color = tier.Color
		light.Brightness = 1.5
		light.Range = 10
		light.Parent = egg
	end

	local marker = Instance.new("BoolValue")
	marker.Name = "PetMarker"
	marker.Value = true
	marker.Parent = egg

	egg.Anchored = wasAnchored

	-- 5) 프롬프트 이름 갱신
	local prompt = egg:FindFirstChild("EggPrompt")
	if prompt then
		prompt.ObjectText = tier.PetName
	end
end

local function hatchEgg(egg, info, base)
	local tier = Config.GetEggTier(info.Tier)
	info.Hatched = true
	info.HatchRemaining = 0
	info.Stored = 0
	applyPetVisual(egg, tier)
	refreshDisplay(egg)
	if base.Owner then
		GameState.Notify(base.Owner, ("%s이(가) 부화했습니다! 초당 %d Cash 생산 시작!"):format(tier.PetName, tier.IncomePerSecond), "Success")
	end
end

-- ---------------------------------------------------------------------
-- 1초 루프: 부화 카운트다운 / 수익 누적
-- ---------------------------------------------------------------------
task.spawn(function()
	while true do
		task.wait(1)
		for index = 1, GameState.BaseCount do
			local base = GameState.Bases[index]
			if base and base.Owner then
				for _, slot in pairs(base.Slots) do
					local egg = slot.Egg
					local info = egg and GameState.GetEggInfo(egg)
					if info and info.State == "Placed" then
						if not info.Hatched then
							info.HatchRemaining = (info.HatchRemaining or 0) - 1
							if info.HatchRemaining <= 0 then
								local ok, err = pcall(hatchEgg, egg, info, base)
								if not ok then
									warn("[HatchManager] 부화 오류: " .. tostring(err))
								end
							else
								refreshDisplay(egg)
							end
						else
							info.Stored = (info.Stored or 0) + Config.GetEggTier(info.Tier).IncomePerSecond
							refreshDisplay(egg)
						end
					end
				end
			end
		end
	end
end)

-- ---------------------------------------------------------------------
-- 초록 발판 수령
-- ---------------------------------------------------------------------
local PAD_COLOR = Color3.fromRGB(60, 220, 90)
local PAD_FLASH = Color3.fromRGB(200, 255, 200)

local function connectPad(base, slot)
	local pad = slot.CollectPad
	local debounce = false
	pad.Touched:Connect(function(hit)
		if debounce then
			return
		end
		local character = hit:FindFirstAncestorOfClass("Model")
		local player = character and Players:GetPlayerFromCharacter(character)
		if not player or player ~= base.Owner then
			return
		end
		local egg = slot.Egg
		local info = egg and GameState.GetEggInfo(egg)
		if not info or info.State ~= "Placed" or (info.Stored or 0) <= 0 then
			return
		end
		debounce = true
		local amount = info.Stored
		info.Stored = 0
		GameState.AddCash(player, amount)
		refreshDisplay(egg)
		GameState.Notify(player, ("+%s Cash 수령!"):format(Config.FormatNumber(amount)), "Success")

		pad.Color = PAD_FLASH
		TweenService:Create(pad, TweenInfo.new(0.5), { Color = PAD_COLOR }):Play()
		task.wait(0.4)
		debounce = false
	end)
end

for index = 1, GameState.BaseCount do
	local base = GameState.Bases[index]
	for _, slot in pairs(base.Slots) do
		connectPad(base, slot)
	end
end
