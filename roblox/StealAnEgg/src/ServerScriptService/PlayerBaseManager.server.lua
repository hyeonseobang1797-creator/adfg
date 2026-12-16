-- =====================================================================
-- PlayerBaseManager (Script)
-- 위치: ServerScriptService > PlayerBaseManager
-- 리더보드(Cash/Steals) 생성, 기지 자동 배정, 스폰 텔레포트,
-- 간판 갱신, 퇴장 시 기지 초기화, 대기열(5번째 이후 접속자) 처리
-- =====================================================================

local Players = game:GetService("Players")
local ServerScriptService = game:GetService("ServerScriptService")

local GameState = require(ServerScriptService:WaitForChild("GameState"))
local Config = GameState.Config

local waitingQueue = {} -- 기지가 없어 대기 중인 플레이어 (접속 순서)

-- ---------------------------------------------------------------------
-- 리더보드
-- ---------------------------------------------------------------------
local function createLeaderstats(player)
	if player:FindFirstChild("leaderstats") then
		return
	end
	local leaderstats = Instance.new("Folder")
	leaderstats.Name = "leaderstats"

	local cash = Instance.new("IntValue")
	cash.Name = "Cash"
	cash.Value = Config.StartingCash
	cash.Parent = leaderstats

	local steals = Instance.new("IntValue")
	steals.Name = "Steals"
	steals.Value = 0
	steals.Parent = leaderstats

	leaderstats.Parent = player
end

-- ---------------------------------------------------------------------
-- 텔레포트
-- ---------------------------------------------------------------------
local function teleportToBase(player, character)
	character = character or player.Character
	if not character then
		return
	end
	local root = character:WaitForChild("HumanoidRootPart", 10)
	if not root then
		return
	end
	-- 기본 스폰 위치 배치가 끝난 뒤에 이동시키기 위해 한 프레임 이상 대기
	task.wait(0.1)
	if not character.Parent or player.Character ~= character then
		return
	end
	local base = GameState.GetBaseOfPlayer(player)
	character:PivotTo(GameState.GetBaseSpawnCFrame(base))
end

-- ---------------------------------------------------------------------
-- 기지 배정 / 대기열
-- ---------------------------------------------------------------------
local function removeFromQueue(player)
	local index = table.find(waitingQueue, player)
	if index then
		table.remove(waitingQueue, index)
	end
end

local function announceBase(player, base)
	task.delay(2, function()
		if player.Parent then
			GameState.Notify(
				player,
				("%d번 기지가 배정되었습니다! 알을 모아 서버 최고 부자가 되세요."):format(base.Index),
				"Success"
			)
		end
	end)
end

local function tryAssignBase(player)
	local base = GameState.AssignBase(player)
	if base then
		removeFromQueue(player)
		announceBase(player, base)
		return base
	end
	if not table.find(waitingQueue, player) then
		table.insert(waitingQueue, player)
	end
	task.delay(2, function()
		if player.Parent then
			GameState.Notify(player, "모든 기지가 사용 중입니다. 빈 기지가 생기면 자동으로 배정됩니다.", "Warning")
		end
	end)
	return nil
end

local function processWaitingQueue()
	local index = 1
	while index <= #waitingQueue do
		local player = waitingQueue[index]
		if not player.Parent or not GameState.GetData(player) then
			table.remove(waitingQueue, index)
		else
			local base = GameState.AssignBase(player)
			if not base then
				break
			end
			table.remove(waitingQueue, index)
			announceBase(player, base)
			task.spawn(teleportToBase, player, player.Character)
		end
	end
end

-- ---------------------------------------------------------------------
-- 캐릭터 스폰
-- ---------------------------------------------------------------------
local function onCharacterAdded(player, character)
	local humanoid = character:WaitForChild("Humanoid", 10)
	if not humanoid then
		return
	end
	GameState.UpdateWalkSpeed(player)
	teleportToBase(player, character)
	if character.Parent and player.Character == character then
		GameState.Signals.CharacterReady:Fire(player, character)
	end
end

-- ---------------------------------------------------------------------
-- 접속 / 퇴장
-- ---------------------------------------------------------------------
local function onPlayerAdded(player)
	if GameState.GetData(player) then
		return
	end
	createLeaderstats(player)
	GameState.CreatePlayerData(player)
	tryAssignBase(player)

	player.CharacterAdded:Connect(function(character)
		onCharacterAdded(player, character)
	end)
	if player.Character then
		task.spawn(onCharacterAdded, player, player.Character)
	end

	GameState.Signals.PlayerDataReady:Fire(player)
end

local function onPlayerRemoving(player)
	removeFromQueue(player)

	-- 1) 들고 있던 알을 바닥에 떨어뜨림 (2단계 EggManager 가 등록하는 함수)
	local dropHook = GameState.Hooks.DropCarriedEgg
	if dropHook then
		local ok, err = pcall(dropHook, player, "Leave")
		if not ok then
			warn("[PlayerBaseManager] 퇴장 드롭 처리 오류: " .. tostring(err))
		end
	end

	-- 2) 기지의 알 / 수익 / 방어막 / 간판 초기화
	local base = GameState.GetBaseOfPlayer(player)
	if base then
		GameState.ReleaseBase(base)
	end

	-- 3) 데이터 삭제
	GameState.RemovePlayerData(player)

	-- 4) 대기 중인 플레이어에게 빈 기지 배정
	if base then
		task.defer(processWaitingQueue)
	end
end

Players.PlayerAdded:Connect(onPlayerAdded)
Players.PlayerRemoving:Connect(onPlayerRemoving)

for _, player in ipairs(Players:GetPlayers()) do
	task.spawn(onPlayerAdded, player)
end

-- 시작 시 모든 간판을 "빈 기지"로 표시
for index = 1, GameState.BaseCount do
	GameState.UpdateSign(GameState.Bases[index])
end
