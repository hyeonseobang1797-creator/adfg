#!/usr/bin/env python3
"""StealAnEgg.rbxlx 생성기: 3D 맵 + src/ 의 모든 스크립트를 하나의 place 파일로 조립."""
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "src")
OUT = os.path.join(ROOT, "StealAnEgg.rbxlx")

MATERIAL = {
    "Plastic": 256, "SmoothPlastic": 272, "Neon": 288, "WoodPlanks": 528, "Wood": 512,
    "Marble": 784, "Slate": 800, "Concrete": 816, "Brick": 848, "Metal": 1088,
    "Grass": 1280, "Sand": 1296, "Glass": 1568,
}

_ref = [0]


def ref():
    _ref[0] += 1
    return "RBX%d" % _ref[0]


def esc(text):
    return (text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;"))


def fmt(v):
    v = round(v, 4)
    if v == 0:
        v = 0.0
    s = ("%.4f" % v).rstrip("0").rstrip(".")
    return s if s not in ("", "-0") else "0"


def color_uint(rgb):
    r, g, b = rgb
    return str(0xFF000000 | (r << 16) | (g << 8) | b)


class Node:
    def __init__(self, cls, name, props=None):
        self.cls = cls
        self.name = name
        self.props = props or []
        self.children = []

    def add(self, child):
        self.children.append(child)
        return child

    def xml(self, out, indent=0):
        pad = "  " * indent
        out.append('%s<Item class="%s" referent="%s">' % (pad, self.cls, ref()))
        out.append("%s  <Properties>" % pad)
        out.append('%s    <string name="Name">%s</string>' % (pad, esc(self.name)))
        for p in self.props:
            out.append("%s    %s" % (pad, p))
        out.append("%s  </Properties>" % pad)
        for c in self.children:
            c.xml(out, indent + 1)
        out.append("%s</Item>" % pad)


# ---------------------------------------------------------------- CFrame
def rot_y(deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return [[c, 0, s], [0, 1, 0], [-s, 0, c]]


IDENT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]


def mat_vec(m, v):
    return [sum(m[i][j] * v[j] for j in range(3)) for i in range(3)]


def cframe_xml(pos, rot):
    parts = ["<X>%s</X><Y>%s</Y><Z>%s</Z>" % tuple(fmt(x) for x in pos)]
    for i in range(3):
        for j in range(3):
            parts.append("<R%d%d>%s</R%d%d>" % (i, j, fmt(rot[i][j]), i, j))
    return '<CoordinateFrame name="CFrame">%s</CoordinateFrame>' % "".join(parts)


def part(name, size, pos, rot=IDENT, color=(163, 162, 165), material="SmoothPlastic",
         transparency=0.0, anchored=True, collide=True, shape=1, cls="Part",
         touch=True, cast_shadow=True, extra=None):
    props = [
        "<bool name=\"Anchored\">%s</bool>" % ("true" if anchored else "false"),
        "<bool name=\"CanCollide\">%s</bool>" % ("true" if collide else "false"),
        "<bool name=\"CanTouch\">%s</bool>" % ("true" if touch else "false"),
        "<bool name=\"CastShadow\">%s</bool>" % ("true" if cast_shadow else "false"),
        cframe_xml(pos, rot),
        '<Color3uint8 name="Color3uint8">%s</Color3uint8>' % color_uint(color),
        '<token name="Material">%d</token>' % MATERIAL[material],
        '<float name="Transparency">%s</float>' % fmt(transparency),
        '<token name="shape">%d</token>' % shape,
        '<token name="TopSurface">0</token>',
        '<token name="BottomSurface">0</token>',
        '<Vector3 name="size"><X>%s</X><Y>%s</Y><Z>%s</Z></Vector3>' % tuple(fmt(x) for x in size),
    ]
    if extra:
        props += extra
    return Node(cls, name, props)


def script(cls, name, path):
    with open(path, encoding="utf-8") as f:
        source = f.read()
    if "]]>" in source:
        sys.exit("CDATA 종료 문자열이 소스에 포함되어 있습니다: " + path)
    props = ['<ProtectedString name="Source"><![CDATA[%s]]></ProtectedString>' % source]
    if cls in ("Script", "LocalScript"):
        props.append('<bool name="Disabled">false</bool>')
    return Node(cls, name, props)


# ---------------------------------------------------------------- 기지
BASES = [
    # 번호, 중심, 회전(도) - 로컬 -Z(입구)가 맵 중앙을 향함, 테마 색
    (1, (0, 0, -110), 180, (215, 85, 85)),    # 북
    (2, (110, 0, 0), 90, (80, 140, 230)),      # 동
    (3, (0, 0, 110), 0, (85, 190, 100)),       # 남
    (4, (-110, 0, 0), -90, (175, 110, 220)),   # 서
]

FLOOR_TOP = 0.4
WALL_H = 14
HALF = 25


def build_base(index, center, angle, theme):
    rot = rot_y(angle)

    def world(local):
        v = mat_vec(rot, local)
        return [center[0] + v[0], center[1] + v[1], center[2] + v[2]]

    def lp(name, size, local, **kw):
        return part(name, size, world(local), rot, **kw)

    model = Node("Model", "Base%d" % index)
    dark = tuple(int(c * 0.6) for c in theme)

    model.add(lp("Floor", (50, 0.4, 50), (0, 0.2, 0), color=(225, 220, 205), material="WoodPlanks"))
    wy = FLOOR_TOP + WALL_H / 2
    model.add(lp("Wall_Back", (50, WALL_H, 2), (0, wy, HALF - 1), color=theme, material="Brick"))
    model.add(lp("Wall_Left", (2, WALL_H, 50), (-(HALF - 1), wy, 0), color=theme, material="Brick"))
    model.add(lp("Wall_Right", (2, WALL_H, 50), (HALF - 1, wy, 0), color=theme, material="Brick"))
    model.add(lp("Wall_FrontLeft", (19, WALL_H, 2), (-15.5, wy, -(HALF - 1)), color=theme, material="Brick"))
    model.add(lp("Wall_FrontRight", (19, WALL_H, 2), (15.5, wy, -(HALF - 1)), color=theme, material="Brick"))
    # 문기둥 장식
    model.add(lp("DoorFrameL", (1.2, WALL_H + 1, 2.6), (-6.6, FLOOR_TOP + (WALL_H + 1) / 2, -(HALF - 1)),
                 color=(60, 60, 70), material="Metal"))
    model.add(lp("DoorFrameR", (1.2, WALL_H + 1, 2.6), (6.6, FLOOR_TOP + (WALL_H + 1) / 2, -(HALF - 1)),
                 color=(60, 60, 70), material="Metal"))

    # 레이저 방어막 (상태/충돌은 ShopAndLaserManager 가 제어)
    model.add(lp("LaserDoor", (12, WALL_H, 0.6), (0, wy, -(HALF - 1)), color=(255, 90, 90),
                 material="Neon", transparency=0.8, collide=False, cast_shadow=False))

    # 방어막 버튼 (입구 안쪽 오른편)
    model.add(lp("ButtonStand", (2.4, 2.6, 2.4), (10, FLOOR_TOP + 1.3, -19), color=(50, 50, 60), material="Metal"))
    model.add(lp("LaserButton", (1.8, 0.6, 1.8), (10, FLOOR_TOP + 2.9, -19), color=(255, 40, 40), material="Neon"))

    # 간판 (입구 위)
    model.add(lp("Sign", (26, 6, 1), (0, FLOOR_TOP + WALL_H + 3, -(HALF - 1)), color=(45, 35, 30), material="Wood"))

    # 주인 스폰 지점
    model.add(lp("SpawnPoint", (6, 0.2, 6), (0, FLOOR_TOP + 0.1, -2), color=theme, material="Neon",
                 transparency=0.5, collide=False, touch=False, cast_shadow=False))

    # 거치대 5개 + 수령 발판
    slots = model.add(Node("Folder", "Slots"))
    for s in range(5):
        x = -20 + s * 10
        slot = slots.add(Node("Model", "Slot%d" % (s + 1)))
        slot.add(lp("PedestalBase", (5, 0.6, 5), (x, FLOOR_TOP + 0.3, 17), color=dark, material="Concrete"))
        slot.add(lp("Pedestal", (3.6, 3, 3.6), (x, FLOOR_TOP + 0.6 + 1.5, 17), color=(235, 235, 240), material="Marble"))
        slot.add(lp("CollectPad", (5, 0.3, 5), (x, FLOOR_TOP + 0.15, 10), color=(60, 220, 90), material="Neon"))
    return model


def build_map():
    map_folder = Node("Folder", "Map")
    map_folder.add(part("Ground", (440, 4, 440), (0, -2, 0), color=(95, 170, 80), material="Grass"))
    map_folder.add(part("EggSpawnZone", (60, 0.4, 60), (0, 0.2, 0), color=(240, 220, 150), material="Sand"))
    map_folder.add(part("SpawnZoneRing", (66, 0.3, 66), (0, 0.15, 0), color=(200, 170, 100), material="Concrete"))
    # 중앙 장식 기둥
    map_folder.add(part("CenterPillar", (2, 1, 2), (0, 0.9, 0), color=(255, 215, 80), material="Neon",
                        collide=False, touch=False))

    # 기지로 가는 길
    paths = map_folder.add(Node("Folder", "Paths"))
    paths.add(part("Path_N", (12, 0.2, 52), (0, 0.1, -59), color=(170, 165, 155), material="Concrete"))
    paths.add(part("Path_S", (12, 0.2, 52), (0, 0.1, 59), color=(170, 165, 155), material="Concrete"))
    paths.add(part("Path_E", (52, 0.2, 12), (59, 0.1, 0), color=(170, 165, 155), material="Concrete"))
    paths.add(part("Path_W", (52, 0.2, 12), (-59, 0.1, 0), color=(170, 165, 155), material="Concrete"))

    # 중립 스폰 (기지가 없는 5번째 이후 접속자용)
    spawn = part("CenterSpawn", (8, 1, 8), (40, 0.5, 40), color=(240, 240, 240), material="SmoothPlastic",
                 cls="SpawnLocation",
                 extra=['<bool name="Neutral">true</bool>', '<int name="Duration">0</int>',
                        '<bool name="AllowTeamChangeOnTouch">false</bool>'])
    map_folder.add(spawn)

    # 용암 웅덩이 (대각선 4곳)
    hazards = map_folder.add(Node("Folder", "Hazards"))
    for i, (x, z) in enumerate([(70, 70), (-70, 70), (70, -70), (-70, -70)]):
        hazards.add(part("Lava%d" % (i + 1), (22, 0.4, 22), (x, 0.2, z), color=(255, 90, 20),
                         material="Neon"))

    # 나무 장식 (기본 도형)
    trees = map_folder.add(Node("Folder", "Trees"))
    for i, (x, z) in enumerate([(160, 160), (-160, 160), (160, -160), (-160, -160),
                                (175, 60), (-175, -60), (60, -175), (-60, 175)]):
        trees.add(part("Trunk%d" % i, (2.5, 10, 2.5), (x, 5, z), color=(110, 75, 45), material="Wood"))
        trees.add(part("Leaves%d" % i, (11, 11, 11), (x, 13, z), color=(60, 150, 60), material="Grass", shape=0))
    return map_folder


def build():
    services = []

    workspace = Node("Workspace", "Workspace", [
        '<float name="FallenPartsDestroyHeight">-500</float>',
        '<float name="Gravity">196.2</float>',
    ])
    workspace.add(build_map())
    bases = workspace.add(Node("Folder", "Bases"))
    for index, center, angle, theme in BASES:
        bases.add(build_base(index, center, angle, theme))
    workspace.add(Node("Folder", "WildEggs"))
    workspace.add(Node("Folder", "CarriedEggs"))
    services.append(workspace)

    lighting = Node("Lighting", "Lighting", [
        '<float name="ClockTime">14</float>',
        '<float name="Brightness">2</float>',
        '<bool name="GlobalShadows">true</bool>',
    ])
    services.append(lighting)

    rs = Node("ReplicatedStorage", "ReplicatedStorage")
    rs.add(script("ModuleScript", "GameConfig", os.path.join(SRC, "ReplicatedStorage", "GameConfig.lua")))
    remotes = rs.add(Node("Folder", "Remotes"))
    for name in ("StealAlert", "Notify", "Knockback"):
        remotes.add(Node("RemoteEvent", name))
    remotes.add(Node("RemoteFunction", "ShopRequest"))
    services.append(rs)

    sss = Node("ServerScriptService", "ServerScriptService")
    sss_dir = os.path.join(SRC, "ServerScriptService")
    sss.add(script("ModuleScript", "GameState", os.path.join(sss_dir, "GameState.lua")))
    for name in ("PlayerBaseManager", "EggManager", "BatManager", "HatchManager", "ShopAndLaserManager"):
        sss.add(script("Script", name, os.path.join(sss_dir, name + ".server.lua")))
    services.append(sss)

    starter_player = Node("StarterPlayer", "StarterPlayer", [
        '<float name="CharacterWalkSpeed">16</float>',
    ])
    sps = starter_player.add(Node("StarterPlayerScripts", "StarterPlayerScripts"))
    sps.add(script("LocalScript", "ClientUI", os.path.join(SRC, "StarterPlayerScripts", "ClientUI.client.lua")))
    services.append(starter_player)

    out = ['<?xml version="1.0" encoding="utf-8"?>',
           '<roblox xmlns:xmime="http://www.w3.org/2005/05/xmlmime" '
           'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" '
           'xsi:noNamespaceSchemaLocation="http://www.roblox.com/roblox.xsd" version="4">',
           '  <External>null</External>',
           '  <External>nil</External>']
    for s in services:
        s.xml(out, 1)
    out.append("</roblox>")
    with open(OUT, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(out) + "\n")
    print("wrote", OUT)


if __name__ == "__main__":
    build()
