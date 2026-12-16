-- =====================================================================
-- ClientUI (LocalScript)
-- 위치: StarterPlayer > StarterPlayerScripts > ClientUI
-- 도난 경고 배너, 안내 토스트, 좌측 상점 버튼 + 다크 테마 상점 창,
-- 넉백 적용, 주인 전용/주인 숨김 프롬프트 표시 제어, 운반 상태 표시
-- =====================================================================

local Players = game:GetService("Players")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local SoundService = game:GetService("SoundService")
local TweenService = game:GetService("TweenService")
local Workspace = game:GetService("Workspace")

local player = Players.LocalPlayer
local playerGui = player:WaitForChild("PlayerGui")

local Config = require(ReplicatedStorage:WaitForChild("GameConfig"))
local remotes = ReplicatedStorage:WaitForChild("Remotes")
local stealAlertRemote = remotes:WaitForChild(Config.RemoteNames.StealAlert)
local notifyRemote = remotes:WaitForChild(Config.RemoteNames.Notify)
local knockbackRemote = remotes:WaitForChild(Config.RemoteNames.Knockback)
local shopRemote = remotes:WaitForChild(Config.RemoteNames.ShopRequest)

-- ---------------------------------------------------------------------
-- 공용 UI 도우미
-- ---------------------------------------------------------------------
local FONT = Enum.Font.GothamBold
local FONT_HEAVY = Enum.Font.GothamBlack

local function corner(parent, radius)
	local c = Instance.new("UICorner")
	c.CornerRadius = UDim.new(0, radius or 10)
	c.Parent = parent
	return c
end

local function stroke(parent, color, thickness)
	local s = Instance.new("UIStroke")
	s.Color = color
	s.Thickness = thickness or 2
	s.ApplyStrokeMode = Enum.ApplyStrokeMode.Border
	s.Parent = parent
	return s
end

local function newLabel(props)
	local label = Instance.new("TextLabel")
	label.BackgroundTransparency = 1
	label.Font = props.Font or FONT
	label.TextColor3 = props.Color or Color3.fromRGB(255, 255, 255)
	label.TextScaled = props.Scaled ~= false
	label.TextSize = props.TextSize or 18
	label.Text = props.Text or ""
	label.Size = props.Size or UDim2.fromScale(1, 1)
	label.Position = props.Position or UDim2.new()
	label.AnchorPoint = props.AnchorPoint or Vector2.new()
	label.TextXAlignment = props.XAlign or Enum.TextXAlignment.Center
	label.Name = props.Name or "Label"
	label.Parent = props.Parent
	return label
end

local screenGui = Instance.new("ScreenGui")
screenGui.Name = "StealAnEggUI"
screenGui.ResetOnSpawn = false
screenGui.IgnoreGuiInset = false
screenGui.ZIndexBehavior = Enum.ZIndexBehavior.Sibling
screenGui.Parent = playerGui

-- ---------------------------------------------------------------------
-- 1. 도난 경고 배너 (상단 중앙)
-- ---------------------------------------------------------------------
local banner = Instance.new("Frame")
banner.Name = "StealBanner"
banner.AnchorPoint = Vector2.new(0.5, 0)
banner.Position = UDim2.new(0.5, 0, 0, -120)
banner.Size = UDim2.new(0.55, 0, 0, 74)
banner.BackgroundColor3 = Color3.fromRGB(200, 20, 30)
banner.Visible = false
banner.ZIndex = 20
banner.Parent = screenGui
corner(banner, 12)
stroke(banner, Color3.fromRGB(255, 220, 220), 3)

local bannerGradient = Instance.new("UIGradient")
bannerGradient.Color = ColorSequence.new(Color3.fromRGB(255, 70, 70), Color3.fromRGB(150, 0, 10))
bannerGradient.Rotation = 90
bannerGradient.Parent = banner

local bannerText = newLabel({
	Parent = banner,
	Name = "Message",
	Font = FONT_HEAVY,
	Size = UDim2.new(1, -24, 1, -12),
	Position = UDim2.fromOffset(12, 6),
})
bannerText.TextStrokeTransparency = 0.3
bannerText.ZIndex = 21

local alertSound = Instance.new("Sound")
alertSound.Name = "AlertSound"
alertSound.SoundId = "rbxasset://sounds/electronicpingshort.wav"
alertSound.Volume = 1
alertSound.Parent = SoundService

local bannerToken = 0
local function showStealBanner(thiefName, tierName)
	bannerToken += 1
	local myToken = bannerToken
	bannerText.Text = ("경고! %s님이 당신의 %s을(를) 훔쳐 달아났습니다!"):format(tostring(thiefName), tostring(tierName))
	banner.Visible = true
	banner.Position = UDim2.new(0.5, 0, 0, -120)
	TweenService:Create(banner, TweenInfo.new(0.35, Enum.EasingStyle.Back, Enum.EasingDirection.Out), {
		Position = UDim2.new(0.5, 0, 0, 12),
	}):Play()

	-- 경고음 3회
	task.spawn(function()
		for _ = 1, 3 do
			if myToken ~= bannerToken then
				break
			end
			alertSound:Play()
			task.wait(0.35)
		end
	end)
	-- 깜빡임
	task.spawn(function()
		local t = 0
		while myToken == bannerToken and t < 3 do
			banner.BackgroundColor3 = Color3.fromRGB(255, 40, 40)
			task.wait(0.25)
			banner.BackgroundColor3 = Color3.fromRGB(170, 10, 20)
			task.wait(0.25)
			t += 0.5
		end
	end)

	task.delay(3, function()
		if myToken ~= bannerToken then
			return
		end
		local tween = TweenService:Create(banner, TweenInfo.new(0.3, Enum.EasingStyle.Quad, Enum.EasingDirection.In), {
			Position = UDim2.new(0.5, 0, 0, -120),
		})
		tween:Play()
		tween.Completed:Wait()
		if myToken == bannerToken then
			banner.Visible = false
		end
	end)
end

stealAlertRemote.OnClientEvent:Connect(showStealBanner)

-- ---------------------------------------------------------------------
-- 2. 안내 토스트 (하단 중앙)
-- ---------------------------------------------------------------------
local toastHolder = Instance.new("Frame")
toastHolder.Name = "Toasts"
toastHolder.AnchorPoint = Vector2.new(0.5, 1)
toastHolder.Position = UDim2.new(0.5, 0, 1, -110)
toastHolder.Size = UDim2.new(0.5, 0, 0, 200)
toastHolder.BackgroundTransparency = 1
toastHolder.Parent = screenGui

local toastLayout = Instance.new("UIListLayout")
toastLayout.SortOrder = Enum.SortOrder.LayoutOrder
toastLayout.VerticalAlignment = Enum.VerticalAlignment.Bottom
toastLayout.HorizontalAlignment = Enum.HorizontalAlignment.Center
toastLayout.Padding = UDim.new(0, 6)
toastLayout.Parent = toastHolder

local TOAST_COLORS = {
	Info = Color3.fromRGB(60, 120, 220),
	Success = Color3.fromRGB(40, 170, 80),
	Warning = Color3.fromRGB(215, 150, 30),
	Error = Color3.fromRGB(200, 50, 50),
}

local toastCounter = 0
local function showToast(message, kind)
	toastCounter += 1
	local toast = Instance.new("Frame")
	toast.Name = "Toast"
	toast.LayoutOrder = toastCounter
	toast.Size = UDim2.new(1, 0, 0, 36)
	toast.BackgroundColor3 = Color3.fromRGB(25, 25, 32)
	toast.BackgroundTransparency = 0.1
	toast.Parent = toastHolder
	corner(toast, 8)
	stroke(toast, TOAST_COLORS[kind] or TOAST_COLORS.Info, 2)

	local label = newLabel({
		Parent = toast,
		Text = tostring(message),
		Size = UDim2.new(1, -20, 1, -8),
		Position = UDim2.fromOffset(10, 4),
	})
	label.TextStrokeTransparency = 0.6

	local children = 0
	for _, child in ipairs(toastHolder:GetChildren()) do
		if child:IsA("Frame") then
			children += 1
		end
	end
	if children > 4 then
		for _, child in ipairs(toastHolder:GetChildren()) do
			if child:IsA("Frame") and child ~= toast then
				child:Destroy()
				break
			end
		end
	end

	task.delay(3, function()
		if toast.Parent then
			local tween = TweenService:Create(toast, TweenInfo.new(0.4), { BackgroundTransparency = 1 })
			TweenService:Create(label, TweenInfo.new(0.4), { TextTransparency = 1 }):Play()
			tween:Play()
			tween.Completed:Wait()
			toast:Destroy()
		end
	end)
end

notifyRemote.OnClientEvent:Connect(showToast)

-- ---------------------------------------------------------------------
-- 3. 운반 상태 표시
-- ---------------------------------------------------------------------
local carryLabel = Instance.new("TextLabel")
carryLabel.Name = "CarryStatus"
carryLabel.AnchorPoint = Vector2.new(0.5, 1)
carryLabel.Position = UDim2.new(0.5, 0, 1, -70)
carryLabel.Size = UDim2.new(0, 360, 0, 32)
carryLabel.BackgroundColor3 = Color3.fromRGB(255, 190, 40)
carryLabel.TextColor3 = Color3.fromRGB(30, 20, 0)
carryLabel.Font = FONT_HEAVY
carryLabel.TextScaled = true
carryLabel.Visible = false
carryLabel.Parent = screenGui
corner(carryLabel, 8)

local function updateCarryLabel()
	local carrying = player:GetAttribute("IsCarrying") == true
	carryLabel.Visible = carrying
	if carrying then
		if player:GetAttribute("OwnsGoldenBat") then
			carryLabel.Text = "알 운반 중! (황금 방망이: 감속 없음)"
		else
			carryLabel.Text = "알 운반 중! 이동 속도 75% - 기지 거치대로!"
		end
	end
end
player:GetAttributeChangedSignal("IsCarrying"):Connect(updateCarryLabel)
player:GetAttributeChangedSignal("OwnsGoldenBat"):Connect(updateCarryLabel)
updateCarryLabel()

-- ---------------------------------------------------------------------
-- 4. 상점 버튼 + 상점 창
-- ---------------------------------------------------------------------
local shopButton = Instance.new("TextButton")
shopButton.Name = "ShopButton"
shopButton.AnchorPoint = Vector2.new(0, 0.5)
shopButton.Position = UDim2.new(0, 16, 0.5, 0)
shopButton.Size = UDim2.fromOffset(110, 52)
shopButton.BackgroundColor3 = Color3.fromRGB(255, 185, 40)
shopButton.Font = FONT_HEAVY
shopButton.Text = "상점"
shopButton.TextSize = 26
shopButton.TextColor3 = Color3.fromRGB(40, 25, 0)
shopButton.AutoButtonColor = true
shopButton.Parent = screenGui
corner(shopButton, 12)
stroke(shopButton, Color3.fromRGB(120, 70, 0), 3)

local shopFrame = Instance.new("Frame")
shopFrame.Name = "ShopFrame"
shopFrame.AnchorPoint = Vector2.new(0.5, 0.5)
shopFrame.Position = UDim2.fromScale(0.5, 0.5)
shopFrame.Size = UDim2.fromOffset(460, 400)
shopFrame.BackgroundColor3 = Color3.fromRGB(24, 24, 30)
shopFrame.Visible = false
shopFrame.ZIndex = 10
shopFrame.Parent = screenGui
corner(shopFrame, 14)
stroke(shopFrame, Color3.fromRGB(70, 70, 85), 2)

local sizeConstraint = Instance.new("UISizeConstraint")
sizeConstraint.MaxSize = Vector2.new(460, 400)
sizeConstraint.Parent = shopFrame

local shopScale = Instance.new("UIScale")
shopScale.Parent = shopFrame

local function updateShopScale()
	local camera = Workspace.CurrentCamera
	if camera then
		local viewport = camera.ViewportSize
		shopScale.Scale = math.clamp(math.min(viewport.X / 520, viewport.Y / 460), 0.55, 1)
	end
end
updateShopScale()
if Workspace.CurrentCamera then
	Workspace.CurrentCamera:GetPropertyChangedSignal("ViewportSize"):Connect(updateShopScale)
end

local header = newLabel({
	Parent = shopFrame,
	Name = "Title",
	Text = "상점",
	Font = FONT_HEAVY,
	Size = UDim2.new(1, -120, 0, 40),
	Position = UDim2.fromOffset(20, 12),
	XAlign = Enum.TextXAlignment.Left,
})
header.ZIndex = 11

local cashLabel = newLabel({
	Parent = shopFrame,
	Name = "Cash",
	Color = Color3.fromRGB(255, 215, 70),
	Size = UDim2.new(1, -40, 0, 24),
	Position = UDim2.fromOffset(20, 54),
	XAlign = Enum.TextXAlignment.Left,
})
cashLabel.ZIndex = 11

local closeButton = Instance.new("TextButton")
closeButton.Name = "Close"
closeButton.AnchorPoint = Vector2.new(1, 0)
closeButton.Position = UDim2.new(1, -12, 0, 12)
closeButton.Size = UDim2.fromOffset(40, 40)
closeButton.BackgroundColor3 = Color3.fromRGB(200, 55, 55)
closeButton.Font = FONT_HEAVY
closeButton.Text = "X"
closeButton.TextSize = 22
closeButton.TextColor3 = Color3.fromRGB(255, 255, 255)
closeButton.ZIndex = 11
closeButton.Parent = shopFrame
corner(closeButton, 10)

local list = Instance.new("Frame")
list.Name = "Items"
list.BackgroundTransparency = 1
list.Position = UDim2.fromOffset(16, 90)
list.Size = UDim2.new(1, -32, 1, -104)
list.ZIndex = 11
list.Parent = shopFrame

local listLayout = Instance.new("UIListLayout")
listLayout.SortOrder = Enum.SortOrder.LayoutOrder
listLayout.Padding = UDim.new(0, 10)
listLayout.Parent = list

local itemRows = {}

local function createItemRow(item, order)
	local row = Instance.new("Frame")
	row.Name = item.Id
	row.LayoutOrder = order
	row.Size = UDim2.new(1, 0, 0, 88)
	row.BackgroundColor3 = Color3.fromRGB(38, 38, 48)
	row.ZIndex = 12
	row.Parent = list
	corner(row, 10)

	local nameLabel = newLabel({
		Parent = row,
		Name = "ItemName",
		Text = item.DisplayName,
		Font = FONT_HEAVY,
		Size = UDim2.new(0.62, 0, 0, 30),
		Position = UDim2.fromOffset(14, 10),
		XAlign = Enum.TextXAlignment.Left,
	})
	nameLabel.ZIndex = 13

	local descLabel = newLabel({
		Parent = row,
		Name = "Description",
		Text = item.Description,
		Color = Color3.fromRGB(185, 185, 200),
		Size = UDim2.new(0.62, 0, 0, 20),
		Position = UDim2.fromOffset(14, 42),
		XAlign = Enum.TextXAlignment.Left,
	})
	descLabel.ZIndex = 13

	local levelLabel = newLabel({
		Parent = row,
		Name = "Level",
		Color = Color3.fromRGB(130, 200, 255),
		Size = UDim2.new(0.62, 0, 0, 18),
		Position = UDim2.fromOffset(14, 64),
		XAlign = Enum.TextXAlignment.Left,
	})
	levelLabel.ZIndex = 13

	local buy = Instance.new("TextButton")
	buy.Name = "Buy"
	buy.AnchorPoint = Vector2.new(1, 0.5)
	buy.Position = UDim2.new(1, -12, 0.5, 0)
	buy.Size = UDim2.new(0.32, 0, 0, 52)
	buy.Font = FONT_HEAVY
	buy.TextScaled = true
	buy.TextColor3 = Color3.fromRGB(255, 255, 255)
	buy.ZIndex = 13
	buy.Parent = row
	corner(buy, 10)
	local buyPadding = Instance.new("UIPadding")
	buyPadding.PaddingLeft = UDim.new(0, 6)
	buyPadding.PaddingRight = UDim.new(0, 6)
	buyPadding.PaddingTop = UDim.new(0, 8)
	buyPadding.PaddingBottom = UDim.new(0, 8)
	buyPadding.Parent = buy

	itemRows[item.Id] = { Item = item, Row = row, Buy = buy, Level = levelLabel }

	local busy = false
	buy.MouseButton1Click:Connect(function()
		if busy then
			return
		end
		busy = true
		local ok, result = pcall(function()
			return shopRemote:InvokeServer(item.Id)
		end)
		if ok and typeof(result) == "table" then
			showToast(result.Message or "", result.Success and "Success" or "Error")
		else
			showToast("상점 요청에 실패했습니다.", "Error")
		end
		busy = false
	end)
end

for order, item in ipairs(Config.ShopItems) do
	createItemRow(item, order)
end

local function getCash()
	local leaderstats = player:FindFirstChild("leaderstats")
	local cash = leaderstats and leaderstats:FindFirstChild("Cash")
	return cash and cash.Value or 0
end

local BUY_COLOR = Color3.fromRGB(40, 165, 80)
local POOR_COLOR = Color3.fromRGB(90, 90, 100)
local DONE_COLOR = Color3.fromRGB(70, 110, 180)

local function refreshShop()
	local cash = getCash()
	cashLabel.Text = ("보유: %s Cash"):format(Config.FormatNumber(cash))

	for id, row in pairs(itemRows) do
		local item = row.Item
		if item.Type == "Speed" then
			local level = player:GetAttribute("SpeedLevel") or 0
			local maxLevel = Config.SpeedUpgrade.MaxLevel
			row.Level.Text = ("현재 Lv.%d / %d  (속도 %d)"):format(level, maxLevel,
				Config.BaseWalkSpeed + level * Config.SpeedUpgrade.SpeedPerLevel)
			if level >= maxLevel then
				row.Buy.Text = "최대 레벨"
				row.Buy.BackgroundColor3 = DONE_COLOR
				row.Buy.AutoButtonColor = false
			else
				row.Buy.Text = ("구매 %s"):format(Config.FormatNumber(item.Price))
				row.Buy.BackgroundColor3 = cash >= item.Price and BUY_COLOR or POOR_COLOR
				row.Buy.AutoButtonColor = true
			end
		else
			local owned = player:GetAttribute("Owns" .. id) == true
			row.Level.Text = owned and "보유 중인 무기" or "미보유"
			if owned then
				row.Buy.Text = "보유 중"
				row.Buy.BackgroundColor3 = DONE_COLOR
				row.Buy.AutoButtonColor = false
			else
				row.Buy.Text = ("구매 %s"):format(Config.FormatNumber(item.Price))
				row.Buy.BackgroundColor3 = cash >= item.Price and BUY_COLOR or POOR_COLOR
				row.Buy.AutoButtonColor = true
			end
		end
	end
end

local function setShopOpen(open)
	shopFrame.Visible = open
	shopButton.Text = open and "닫기" or "상점"
	if open then
		refreshShop()
	end
end

shopButton.MouseButton1Click:Connect(function()
	setShopOpen(not shopFrame.Visible)
end)
closeButton.MouseButton1Click:Connect(function()
	setShopOpen(false)
end)

for _, attributeName in ipairs({ "SpeedLevel", "OwnsSteelBat", "OwnsGoldenBat" }) do
	player:GetAttributeChangedSignal(attributeName):Connect(refreshShop)
end

task.spawn(function()
	local leaderstats = player:WaitForChild("leaderstats", 30)
	local cash = leaderstats and leaderstats:WaitForChild("Cash", 10)
	if cash then
		cash.Changed:Connect(refreshShop)
	end
	refreshShop()
end)

-- ---------------------------------------------------------------------
-- 5. 넉백 적용 (캐릭터 물리는 클라이언트 소유)
-- ---------------------------------------------------------------------
local knockbackToken = 0
knockbackRemote.OnClientEvent:Connect(function(velocity, stunTime)
	local character = player.Character
	local humanoid = character and character:FindFirstChildOfClass("Humanoid")
	local root = character and character:FindFirstChild("HumanoidRootPart")
	if not humanoid or not root or humanoid.Health <= 0 or typeof(velocity) ~= "Vector3" then
		return
	end
	knockbackToken += 1
	local myToken = knockbackToken
	humanoid.PlatformStand = true
	root.AssemblyLinearVelocity = velocity
	root.AssemblyAngularVelocity = Vector3.new(math.random(-6, 6), math.random(-6, 6), math.random(-6, 6))
	task.delay(tonumber(stunTime) or 0.6, function()
		if myToken == knockbackToken and humanoid.Parent then
			humanoid.PlatformStand = false
			humanoid:ChangeState(Enum.HumanoidStateType.GettingUp)
		end
	end)
end)

-- ---------------------------------------------------------------------
-- 6. 프롬프트 표시 제어
--   OnlyUserId : 해당 유저에게만 보임 (거치대 "알 놓기", 레이저 버튼)
--   HideUserId : 해당 유저에게는 숨김 (내 기지 알의 "훔치기")
--   (서버는 Enabled 를 바꾸지 않고 상태가 바뀔 때마다 프롬프트를 새로 만든다)
-- ---------------------------------------------------------------------
local function refreshPrompt(prompt)
	local onlyUserId = prompt:GetAttribute("OnlyUserId")
	local hideUserId = prompt:GetAttribute("HideUserId")
	local visible = true
	if onlyUserId ~= nil and onlyUserId ~= player.UserId then
		visible = false
	end
	if hideUserId ~= nil and hideUserId == player.UserId then
		visible = false
	end
	prompt.Enabled = visible
end

local function watchPrompt(instance)
	if not instance:IsA("ProximityPrompt") then
		return
	end
	refreshPrompt(instance)
	instance:GetAttributeChangedSignal("OnlyUserId"):Connect(function()
		refreshPrompt(instance)
	end)
	instance:GetAttributeChangedSignal("HideUserId"):Connect(function()
		refreshPrompt(instance)
	end)
end

for _, descendant in ipairs(Workspace:GetDescendants()) do
	watchPrompt(descendant)
end
Workspace.DescendantAdded:Connect(watchPrompt)
