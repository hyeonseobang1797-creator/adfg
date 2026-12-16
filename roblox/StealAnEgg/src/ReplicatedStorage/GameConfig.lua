-- =====================================================================
-- GameConfig (ModuleScript)
-- 위치: ReplicatedStorage > GameConfig
-- 서버와 클라이언트가 함께 읽는 모든 게임 수치/데이터 정의
-- =====================================================================

local GameConfig = {}

-- ---------------------------------------------------------------------
-- 기본 플레이어 설정
-- ---------------------------------------------------------------------
GameConfig.MaxPlayers = 4              -- 기지 4개 = 최대 4명
GameConfig.StartingCash = 50           -- 접속 시 지급 Cash
GameConfig.BaseWalkSpeed = 16          -- 기본 이동 속도
GameConfig.CarrySpeedMultiplier = 0.75 -- 알 운반 시 이동 속도 배율

-- ---------------------------------------------------------------------
-- 알 스폰 / 운반 / 거치
-- ---------------------------------------------------------------------
GameConfig.EggSpawnInterval = 5        -- 중앙 스폰 주기(초)
GameConfig.MaxWildEggs = 15            -- 맵 전체 야생 알 최대 개수
GameConfig.PickupHoldDuration = 0.4    -- 야생 알 줍기 홀드 시간
GameConfig.StealHoldDuration = 1.5     -- 남의 알 훔치기 홀드 시간
GameConfig.PlaceHoldDuration = 0       -- 거치대에 놓기 홀드 시간
GameConfig.DropRepickCooldown = 2      -- 떨어뜨린 당사자 재획득 금지 시간
GameConfig.CarryHeightOffset = 4.8     -- 머리 위 운반 높이(HumanoidRootPart 기준)
GameConfig.PromptMaxDistance = 10      -- 상호작용 거리
GameConfig.FallDeathY = -30            -- 이 높이 아래로 떨어지면 낙사 처리
GameConfig.PedestalsPerBase = 5        -- 기지당 거치대 수

-- ---------------------------------------------------------------------
-- 레이저 방어막
-- ---------------------------------------------------------------------
GameConfig.Laser = {
	Cost = 100,         -- 가동 비용
	Duration = 30,      -- 가동 시간(초)
	Cooldown = 60,      -- 가동 종료 후 재충전 시간(초)
	PromptDistance = 10,
}

-- ---------------------------------------------------------------------
-- 방망이 전투
-- ---------------------------------------------------------------------
GameConfig.Bat = {
	Cooldown = 1,        -- 공격 쿨타임(초)
	Range = 9,           -- 타격 거리(스터드)
	FrontDot = 0.25,     -- 정면 판정(1에 가까울수록 좁음)
	UpwardRatio = 0.35,  -- 넉백 파워 대비 위쪽 비율
	UpwardMin = 22,      -- 최소 위쪽 속도
	StunTime = 0.6,      -- 넉백 중 조작 불가 시간
	SwingTime = 0.25,    -- 휘두르기 연출 시간
}

-- ---------------------------------------------------------------------
-- 부화
-- ---------------------------------------------------------------------
GameConfig.Hatch = {
	GrowScale = 1.35,    -- 부화 시 크기 배율
}

-- ---------------------------------------------------------------------
-- 알 등급 데이터 (총 3종)
-- ---------------------------------------------------------------------
GameConfig.EggTierOrder = { "Common", "Rare", "Legendary" }

GameConfig.EggTiers = {
	Common = {
		Id = "Common",
		DisplayName = "일반 알",
		PetName = "아기 병아리",
		SpawnWeight = 60,
		HatchTime = 10,
		IncomePerSecond = 5,
		StealValue = 1,
		Color = Color3.fromRGB(255, 255, 255),
		Material = Enum.Material.SmoothPlastic,
		Transparency = 0,
		Reflectance = 0,
		Size = Vector3.new(2.4, 3, 2.4),
		TextColor = Color3.fromRGB(255, 255, 255),
		Glow = false,
	},
	Rare = {
		Id = "Rare",
		DisplayName = "희귀 알",
		PetName = "푸른 아기 드래곤",
		SpawnWeight = 30,
		HatchTime = 25,
		IncomePerSecond = 20,
		StealValue = 2,
		Color = Color3.fromRGB(45, 125, 255),
		Material = Enum.Material.Glass,
		Transparency = 0.15,
		Reflectance = 0.15,
		Size = Vector3.new(2.6, 3.3, 2.6),
		TextColor = Color3.fromRGB(110, 175, 255),
		Glow = false,
	},
	Legendary = {
		Id = "Legendary",
		DisplayName = "전설 알",
		PetName = "황금 불사조",
		SpawnWeight = 10,
		HatchTime = 60,
		IncomePerSecond = 100,
		StealValue = 5,
		Color = Color3.fromRGB(255, 195, 35),
		Material = Enum.Material.Neon,
		Transparency = 0,
		Reflectance = 0,
		Size = Vector3.new(2.9, 3.7, 2.9),
		TextColor = Color3.fromRGB(255, 215, 60),
		Glow = true,
	},
}

-- ---------------------------------------------------------------------
-- 무기 데이터 (총 3종)
-- ---------------------------------------------------------------------
GameConfig.WeaponOrder = { "WoodenBat", "SteelBat", "GoldenBat" }

GameConfig.Weapons = {
	WoodenBat = {
		Id = "WoodenBat",
		DisplayName = "나무 방망이",
		Knockback = 60,
		Rank = 1,
		Price = 0,
		Color = Color3.fromRGB(150, 100, 55),
		Material = Enum.Material.Wood,
		IgnoreCarryPenalty = false,
	},
	SteelBat = {
		Id = "SteelBat",
		DisplayName = "강철 방망이",
		Knockback = 120,
		Rank = 2,
		Price = 500,
		Color = Color3.fromRGB(175, 180, 190),
		Material = Enum.Material.DiamondPlate,
		IgnoreCarryPenalty = false,
	},
	GoldenBat = {
		Id = "GoldenBat",
		DisplayName = "황금 방망이",
		Knockback = 180,
		Rank = 3,
		Price = 2000,
		Color = Color3.fromRGB(255, 200, 40),
		Material = Enum.Material.Foil,
		IgnoreCarryPenalty = true,
	},
}

-- ---------------------------------------------------------------------
-- 상점
-- ---------------------------------------------------------------------
GameConfig.SpeedUpgrade = {
	Price = 100,
	SpeedPerLevel = 4,
	MaxLevel = 5,
}

GameConfig.ShopItems = {
	{
		Id = "SpeedUpgrade",
		Type = "Speed",
		DisplayName = "이동 속도 업그레이드",
		Description = "기본 이동 속도 +4 (최대 5레벨)",
		Price = GameConfig.SpeedUpgrade.Price,
	},
	{
		Id = "SteelBat",
		Type = "Weapon",
		WeaponId = "SteelBat",
		DisplayName = "강철 방망이",
		Description = "넉백 파워 120 (2배)",
		Price = GameConfig.Weapons.SteelBat.Price,
	},
	{
		Id = "GoldenBat",
		Type = "Weapon",
		WeaponId = "GoldenBat",
		DisplayName = "황금 방망이",
		Description = "넉백 파워 180 (3배) + 알 운반 감속 무시",
		Price = GameConfig.Weapons.GoldenBat.Price,
	},
}

-- ---------------------------------------------------------------------
-- 원격 이벤트 이름 (ReplicatedStorage > Remotes)
-- ---------------------------------------------------------------------
GameConfig.RemoteNames = {
	StealAlert = "StealAlert",   -- RemoteEvent : 서버 -> 기지 주인 (도난 경고)
	Notify = "Notify",           -- RemoteEvent : 서버 -> 클라 (안내 토스트)
	Knockback = "Knockback",     -- RemoteEvent : 서버 -> 피격자 (넉백 적용)
	ShopRequest = "ShopRequest", -- RemoteFunction : 클라 -> 서버 (상점 구매)
}

-- ---------------------------------------------------------------------
-- 유틸 함수
-- ---------------------------------------------------------------------
function GameConfig.GetEggTier(tierId)
	return GameConfig.EggTiers[tierId]
end

function GameConfig.GetWeapon(weaponId)
	return GameConfig.Weapons[weaponId]
end

function GameConfig.GetShopItem(itemId)
	for _, item in ipairs(GameConfig.ShopItems) do
		if item.Id == itemId then
			return item
		end
	end
	return nil
end

-- 가중치 기반 등급 추첨 (60 / 30 / 10)
function GameConfig.RollEggTier(rng)
	rng = rng or Random.new()
	local total = 0
	for _, tierId in ipairs(GameConfig.EggTierOrder) do
		total += GameConfig.EggTiers[tierId].SpawnWeight
	end
	local roll = rng:NextNumber(0, total)
	local accumulated = 0
	for _, tierId in ipairs(GameConfig.EggTierOrder) do
		accumulated += GameConfig.EggTiers[tierId].SpawnWeight
		if roll <= accumulated then
			return tierId
		end
	end
	return GameConfig.EggTierOrder[1]
end

-- 1234567 -> "1,234,567"
function GameConfig.FormatNumber(value)
	local number = math.floor(tonumber(value) or 0)
	local negative = number < 0
	local digits = tostring(math.abs(number))
	local formatted = (digits:reverse():gsub("(%d%d%d)", "%1,")):reverse()
	if formatted:sub(1, 1) == "," then
		formatted = formatted:sub(2)
	end
	if negative then
		formatted = "-" .. formatted
	end
	return formatted
end

return GameConfig
