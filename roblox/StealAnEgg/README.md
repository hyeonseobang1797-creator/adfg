# Steal an Egg (알 훔치기) — Roblox Studio 프로젝트

단계별로 작성되는 Luau 소스와, 마지막 7단계에서 이 소스를 조립해 만드는 `StealAnEgg.rbxlx`.

## 탐색기 구조

```
Workspace
├─ Map (Folder)
│  ├─ Ground, EggSpawnZone, CenterSpawn(SpawnLocation)
│  └─ Hazards (Folder) ─ Lava 파트들
├─ Bases (Folder)
│  └─ Base1 ~ Base4 (Model)            ※ 북/동/남/서, 입구가 맵 중앙을 바라봄
│     ├─ Floor, Wall_*, Sign, SpawnPoint
│     ├─ LaserDoor, LaserButton
│     └─ Slots (Folder) ─ Slot1~Slot5 (Model) ─ Pedestal, CollectPad
├─ WildEggs (Folder)       ※ 야생 알 (코드에서 생성)
└─ CarriedEggs (Folder)    ※ 운반 중인 알 (코드에서 생성)
ReplicatedStorage
├─ GameConfig (ModuleScript)          ← 1단계
└─ Remotes (Folder)                   ← GameState 가 자동 생성
ServerScriptService
├─ GameState (ModuleScript)           ← 1단계 (공유 상태/공용 함수)
├─ PlayerBaseManager (Script)         ← 1단계
├─ EggManager (Script)                ← 2단계
├─ BatManager (Script)                ← 3단계
├─ HatchManager (Script)              ← 4단계
└─ ShopAndLaserManager (Script)       ← 5단계
StarterPlayer > StarterPlayerScripts
└─ ClientUI (LocalScript)             ← 6단계
```

## 사용법

1. `StealAnEgg.rbxlx` 를 더블클릭해 Roblox Studio 에서 열기
2. F5 (Play) — 혼자 테스트, 또는 Test 탭 > Clients and Servers 에서 2~4명으로 멀티 테스트

다시 만들기: `python3 tools/build_rbxlx.py`

## 소스 파일

| 파일 | 탐색기 위치 | 종류 |
|---|---|---|
| `src/ReplicatedStorage/GameConfig.lua` | ReplicatedStorage | ModuleScript |
| `src/ServerScriptService/GameState.lua` | ServerScriptService | ModuleScript |
| `src/ServerScriptService/PlayerBaseManager.server.lua` | ServerScriptService | Script |
| `src/ServerScriptService/EggManager.server.lua` | ServerScriptService | Script |
| `src/ServerScriptService/BatManager.server.lua` | ServerScriptService | Script |
| `src/ServerScriptService/HatchManager.server.lua` | ServerScriptService | Script |
| `src/ServerScriptService/ShopAndLaserManager.server.lua` | ServerScriptService | Script |
| `src/StarterPlayerScripts/ClientUI.client.lua` | StarterPlayer > StarterPlayerScripts | LocalScript |
