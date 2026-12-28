// Built-in Revit BIM Sample Model Schema & Data
// Coordinate system: Right-handed architectural meters (X: East/West, Y: Elevation Up, Z: North/South)
// Each element box = [minX, minY, minZ, sizeX, sizeY, sizeZ]

window.DEFAULT_BIM_PROJECT = {
  projectName: "Atelier_Tower_2025.rvt",
  revitVersion: "Autodesk Revit 2025",
  levels: [
    { code: "1F", name: "Grand Lobby & Gallery", elevation: 0.0, height: 3.8 },
    { code: "2F", name: "Collaborative Design Studio", elevation: 3.8, height: 3.8 },
    { code: "3F", name: "Executive Suite & Sky Terrace", elevation: 7.6, height: 3.8 }
  ],
  gridAxes: {
    x: [
      { label: "A", pos: -10 },
      { label: "B", pos: -3.5 },
      { label: "C", pos: 3.5 },
      { label: "D", pos: 10 }
    ],
    z: [
      { label: "1", pos: -7 },
      { label: "2", pos: 0 },
      { label: "3", pos: 7 }
    ]
  },
  rooms: [
    // 1F
    { level: "1F", name: "Main Reception Lobby", number: "101", area: "88.5 m²", x: -4.2, z: 3.4 },
    { level: "1F", name: "Architectural Model Gallery", number: "102", area: "64.0 m²", x: 6.2, z: 3.2 },
    { level: "1F", name: "Vertical Core & Mechanical", number: "103", area: "32.0 m²", x: -6.8, z: -3.5 },
    { level: "1F", name: "Briefing Auditorium", number: "104", area: "58.2 m²", x: 4.5, z: -3.5 },
    // 2F
    { level: "2F", name: "Open BIM Design Studio", number: "201", area: "112.0 m²", x: 3.0, z: 2.8 },
    { level: "2F", name: "Digital Fabrication Lab", number: "202", area: "76.5 m²", x: -5.5, z: 2.8 },
    { level: "2F", name: "Atrium Lounge", number: "203", area: "44.0 m²", x: 4.5, z: -3.6 },
    // 3F
    { level: "3F", name: "Executive Boardroom", number: "301", area: "72.0 m²", x: -4.5, z: 1.5 },
    { level: "3F", name: "Timber Sky Terrace", number: "302", area: "84.0 m²", x: 6.0, z: 0.5 }
  ],
  doors: [
    { level: "1F", x: -0.9, z: 7.0, width: 1.8, dir: "in-north" },
    { level: "1F", x: 1.8, z: 0.0, width: 1.2, dir: "in-south" },
    { level: "1F", x: -3.5, z: -3.2, width: 1.1, dir: "east" },
    { level: "2F", x: -3.5, z: 2.5, width: 1.2, dir: "east" },
    { level: "2F", x: 1.5, z: 0.0, width: 1.2, dir: "in-south" },
    { level: "3F", x: 2.0, z: 1.2, width: 1.6, dir: "east" }
  ],
  waypoints: [
    {
      id: "wp-lobby",
      name: "1F Main Entrance Arrival",
      level: "1F",
      desc: "Facing the sculpted reception desk and architectural model gallery.",
      vr: { x: -1.5, z: 5.4, yaw: 0.32, pitch: -0.02 },
      cam3d: { yaw: 0.65, pitch: 0.42, dist: 27 }
    },
    {
      id: "wp-exhibit",
      name: "1F Gallery & Curtain Facade",
      level: "1F",
      desc: "Inspect circulation clearances and daylighting across the east glazing.",
      vr: { x: 2.4, z: 4.8, yaw: -0.55, pitch: -0.04 },
      cam3d: { yaw: -0.65, pitch: 0.45, dist: 24 }
    },
    {
      id: "wp-office",
      name: "2F Design Studio & MEP",
      level: "2F",
      desc: "Verify HVAC supply duct soffit clearance above collaborative workstations.",
      vr: { x: -1.8, z: 4.5, yaw: 0.52, pitch: 0.08 },
      cam3d: { yaw: 0.5, pitch: 0.5, dist: 25 }
    },
    {
      id: "wp-boardroom",
      name: "3F Boardroom & Sky Terrace",
      level: "3F",
      desc: "Sightlines from executive seating out toward the timber deck.",
      vr: { x: -7.5, z: 1.5, yaw: 1.55, pitch: -0.03 },
      cam3d: { yaw: 0.85, pitch: 0.38, dist: 24 }
    },
    {
      id: "wp-bird",
      name: "Northeast Aerial Overview",
      level: "ALL",
      desc: "Full architectural massing and three-storey facade composition.",
      vr: { x: -0.5, z: 5.5, yaw: 0.25, pitch: 0.0 },
      cam3d: { yaw: 0.72, pitch: 0.48, dist: 31 }
    }
  ],
  issues: [
    {
      id: "ISS-01",
      title: "2F Primary HVAC Duct Clearance at Column B2",
      severity: "high",
      author: "MEP Engineering",
      level: "2F",
      x: 1.5,
      z: 0.8,
      yaw: -0.4,
      desc: "Verified soffit elevation at +6.85m in VR first-person view; maintain minimum 3.0m finished ceiling height."
    },
    {
      id: "ISS-02",
      title: "1F South Glazing Solar Shading Louvers",
      severity: "medium",
      author: "Architectural Studio",
      level: "1F",
      x: 0.0,
      z: 4.8,
      yaw: 3.1,
      desc: "12m south-facing Low-E curtain span; propose horizontal anodized aluminum brise-soleil fins."
    },
    {
      id: "ISS-03",
      title: "3F Terrace Balustrade & Accessible Threshold",
      severity: "low",
      author: "Technical Detailing",
      level: "3F",
      x: 2.8,
      z: 1.2,
      yaw: 1.57,
      desc: "Confirm 1:12 drainage transition and flush track detail at sliding glass portal."
    }
  ],
  elements: []
};

// Procedurally build clean, accurate BIM elements for 1F, 2F, 3F
(function populateElements() {
  const els = [];
  let seq = 401000;
  const add = (opts) => {
    seq += 17;
    els.push({
      id: "#" + seq,
      phase: "新建工程 (New Construction)",
      ...opts
    });
  };

  const colPositions = [
    [-10, -7], [-3.5, -7], [3.5, -7], [10, -7],
    [-10, 0],  [-3.5, 0],  [3.5, 0],  [10, 0],
    [-10, 7],  [-3.5, 7],  [3.5, 7],  [10, 7]
  ];

  // ========== 1F (+0.0m ~ +3.8m) ==========
  add({
    name: "RC 基礎地坪樓板 250mm",
    category: "Floor",
    revitCategory: "OST_Floors",
    family: "樓板: RC 結構地坪 250mm",
    level: "1F",
    box: [-10.3, -0.25, -7.3, 20.6, 0.25, 14.6],
    color: "#cbd5e1",
    material: "鋼筋混凝土 (FC 280)",
    area: "300.7 m²",
    volume: "75.2 m³"
  });

  // 1F Structural Columns
  colPositions.forEach(([cx, cz], idx) => {
    add({
      name: `RC 矩形柱 C${idx + 1} (600x600)`,
      category: "Column",
      revitCategory: "OST_StructuralColumns",
      family: "結構柱: RC 600x600mm",
      level: "1F",
      box: [cx - 0.3, 0, cz - 0.3, 0.6, 3.8, 0.6],
      color: "#475569",
      material: "高強度混凝土",
      area: "9.1 m²",
      volume: "1.37 m³"
    });
  });

  // 1F Exterior & Interior Walls
  add({
    name: "北側外牆 RC 200mm",
    category: "Wall",
    revitCategory: "OST_Walls",
    family: "基本牆: RC 外牆 200mm",
    level: "1F",
    box: [-10, 0, -7.1, 20, 3.8, 0.2],
    color: "#94a3b8",
    material: "清水模混凝土",
    area: "76.0 m²",
    volume: "15.2 m³"
  });
  add({
    name: "西側外牆 RC 200mm",
    category: "Wall",
    revitCategory: "OST_Walls",
    family: "基本牆: RC 外牆 200mm",
    level: "1F",
    box: [-10.1, 0, -7, 0.2, 3.8, 14],
    color: "#94a3b8",
    material: "清水模混凝土",
    area: "53.2 m²",
    volume: "10.6 m³"
  });
  add({
    name: "東側外牆 RC 200mm (開窗段)",
    category: "Wall",
    revitCategory: "OST_Walls",
    family: "基本牆: RC 外牆 200mm",
    level: "1F",
    box: [9.9, 0, -7, 0.2, 3.8, 7],
    color: "#94a3b8",
    material: "清水模混凝土",
    area: "26.6 m²",
    volume: "5.3 m³"
  });
  // Core shaft walls
  add({
    name: "電梯核心筒牆體 (西)",
    category: "Wall",
    revitCategory: "OST_Walls",
    family: "基本牆: RC 耐震牆 250mm",
    level: "1F",
    box: [-3.6, 0, -7, 0.25, 3.8, 7],
    color: "#64748b",
    material: "鋼筋混凝土",
    area: "26.6 m²",
    volume: "6.65 m³"
  });
  add({
    name: "簡報室隔間牆",
    category: "Wall",
    revitCategory: "OST_Walls",
    family: "基本牆: 輕隔間 150mm",
    level: "1F",
    box: [-3.5, 0, -0.08, 13.5, 3.8, 0.16],
    color: "#cbd5e1",
    material: "雙層石膏板隔音牆",
    area: "51.3 m²",
    volume: "7.7 m³"
  });

  // 1F Curtain Walls
  add({
    name: "南側入口低輻射玻璃帷幕",
    category: "Curtain",
    revitCategory: "OST_CurtainWallPanels",
    family: "帷幕牆: 鋁框複層 Low-E 玻璃",
    level: "1F",
    box: [-9.7, 0, 6.95, 19.4, 3.8, 0.1],
    color: "#38bdf8",
    opacity: 0.42,
    material: "Low-E 雙層膠合玻璃",
    area: "73.7 m²",
    volume: "1.8 m³"
  });
  add({
    name: "東側展示區落地玻璃帷幕",
    category: "Curtain",
    revitCategory: "OST_CurtainWallPanels",
    family: "帷幕牆: 鋁框複層 Low-E 玻璃",
    level: "1F",
    box: [9.95, 0, 0.3, 0.1, 3.8, 6.4],
    color: "#38bdf8",
    opacity: 0.42,
    material: "Low-E 雙層膠合玻璃",
    area: "24.3 m²",
    volume: "0.6 m³"
  });

  // 1F Furniture
  add({
    name: "流線型迎賓服務櫃台",
    category: "Furniture",
    revitCategory: "OST_Furniture",
    family: "家具: 企業接待櫃台 3600mm",
    level: "1F",
    box: [-6.5, 0, 2.2, 3.6, 1.05, 0.9],
    color: "#0f766e",
    material: "人造石檯面 + 胡桃木飾板",
    area: "6.4 m²",
    volume: "1.9 m³"
  });
  add({
    name: "建築實體模型展台 A",
    category: "Furniture",
    revitCategory: "OST_Furniture",
    family: "展示設備: BIM 互動模型台",
    level: "1F",
    box: [4.2, 0, 2.6, 2.8, 0.9, 1.6],
    color: "#10b981",
    material: "烤漆鋼構 + 強化玻璃罩",
    area: "4.5 m²",
    volume: "2.1 m³"
  });
  add({
    name: "大廳洽談沙發組",
    category: "Furniture",
    revitCategory: "OST_Furniture",
    family: "家具: 模組化商務沙發",
    level: "1F",
    box: [-1.5, 0, 1.8, 2.4, 0.75, 1.2],
    color: "#14b8a6",
    material: "灰藍色耐磨織布",
    area: "2.9 m²",
    volume: "1.4 m³"
  });
  add({
    name: "1F 多功能簡報長桌",
    category: "Furniture",
    revitCategory: "OST_Furniture",
    family: "家具: 會議桌 4200x1400mm",
    level: "1F",
    box: [2.2, 0, -4.2, 4.2, 0.76, 1.4],
    color: "#0d9488",
    material: "白橡木實木",
    area: "5.9 m²",
    volume: "0.8 m³"
  });

  // ========== 2F (+3.8m ~ +7.6m) ==========
  add({
    name: "2F RC 結構樓板 200mm",
    category: "Floor",
    revitCategory: "OST_Floors",
    family: "樓板: RC 樓板 200mm",
    level: "2F",
    box: [-10.2, 3.6, -7.2, 20.4, 0.2, 14.4],
    color: "#cbd5e1",
    material: "鋼筋混凝土",
    area: "293.8 m²",
    volume: "58.8 m³"
  });

  colPositions.forEach(([cx, cz], idx) => {
    add({
      name: `2F RC 矩形柱 C${idx + 1}`,
      category: "Column",
      revitCategory: "OST_StructuralColumns",
      family: "結構柱: RC 600x600mm",
      level: "2F",
      box: [cx - 0.3, 3.8, cz - 0.3, 0.6, 3.8, 0.6],
      color: "#475569",
      material: "高強度混凝土",
      area: "9.1 m²",
      volume: "1.37 m³"
    });
  });

  add({
    name: "2F 北側外牆",
    category: "Wall",
    revitCategory: "OST_Walls",
    family: "基本牆: RC 外牆 200mm",
    level: "2F",
    box: [-10, 3.8, -7.1, 20, 3.8, 0.2],
    color: "#94a3b8",
    material: "鋁複合板 + RC",
    area: "76.0 m²",
    volume: "15.2 m³"
  });
  add({
    name: "2F 西側外牆",
    category: "Wall",
    revitCategory: "OST_Walls",
    family: "基本牆: RC 外牆 200mm",
    level: "2F",
    box: [-10.1, 3.8, -7, 0.2, 3.8, 14],
    color: "#94a3b8",
    material: "鋁複合板 + RC",
    area: "53.2 m²",
    volume: "10.6 m³"
  });
  add({
    name: "2F 工作室分區隔牆",
    category: "Wall",
    revitCategory: "OST_Walls",
    family: "基本牆: 輕隔間 150mm",
    level: "2F",
    box: [-3.58, 3.8, -7, 0.16, 3.8, 8.5],
    color: "#cbd5e1",
    material: "吸音隔間板",
    area: "32.3 m²",
    volume: "4.8 m³"
  });
  add({
    name: "2F 南向通透帷幕牆",
    category: "Curtain",
    revitCategory: "OST_CurtainWallPanels",
    family: "帷幕牆: 鋁框複層 Low-E 玻璃",
    level: "2F",
    box: [-9.7, 3.8, 6.95, 19.4, 3.8, 0.1],
    color: "#38bdf8",
    opacity: 0.42,
    material: "Low-E 雙層玻璃",
    area: "73.7 m²",
    volume: "1.8 m³"
  });
  add({
    name: "2F 東向通透帷幕牆",
    category: "Curtain",
    revitCategory: "OST_CurtainWallPanels",
    family: "帷幕牆: 鋁框複層 Low-E 玻璃",
    level: "2F",
    box: [9.95, 3.8, -6.7, 0.1, 3.8, 13.4],
    color: "#38bdf8",
    opacity: 0.42,
    material: "Low-E 雙層玻璃",
    area: "50.9 m²",
    volume: "1.3 m³"
  });

  // 2F MEP Ducts (Ceiling Level)
  add({
    name: "2F 主幹空調送風管 (600x350)",
    category: "MEP",
    revitCategory: "OST_DuctCurves",
    family: "矩形風管: 鍍鋅鋼板保溫風管",
    level: "2F",
    box: [-8.5, 6.85, 1.4, 16.5, 0.38, 0.65],
    color: "#f59e0b",
    material: "鍍鋅鋼板 + PE 保溫材",
    area: "34.0 m²",
    volume: "4.1 m³"
  });
  add({
    name: "2F 北區支線風管 (400x300)",
    category: "MEP",
    revitCategory: "OST_DuctCurves",
    family: "矩形風管: 鍍鋅鋼板風管",
    level: "2F",
    box: [1.5, 6.9, -4.5, 0.45, 0.32, 6.0],
    color: "#fbbf24",
    material: "鍍鋅鋼板",
    area: "9.2 m²",
    volume: "0.86 m³"
  });
  add({
    name: "2F 冰水幹管與消防管線",
    category: "MEP",
    revitCategory: "OST_PipeCurves",
    family: "管路系統: 消防撒水主幹管",
    level: "2F",
    box: [-8.5, 7.05, -2.2, 14.0, 0.18, 0.22],
    color: "#ef4444",
    material: "無縫鋼管 (防鏽紅漆)",
    area: "11.2 m²",
    volume: "0.55 m³"
  });

  // 2F Office Workstations
  for (let i = 0; i < 3; i++) {
    add({
      name: `2F BIM 協作工作站島 #${i + 1}`,
      category: "Furniture",
      revitCategory: "OST_Furniture",
      family: "家具: 四人對向辦公桌組",
      level: "2F",
      box: [-0.8 + i * 3.1, 3.8, 1.8, 2.2, 0.75, 2.4],
      color: "#10b981",
      material: "美耐板桌面 + 粉體烤漆腳架",
      area: "5.3 m²",
      volume: "0.9 m³"
    });
  }

  // ========== 3F (+7.6m ~ +11.4m) ==========
  add({
    name: "3F RC 結構樓板 200mm",
    category: "Floor",
    revitCategory: "OST_Floors",
    family: "樓板: RC 樓板 200mm",
    level: "3F",
    box: [-10.2, 7.4, -7.2, 20.4, 0.2, 14.4],
    color: "#cbd5e1",
    material: "鋼筋混凝土 + 戶外防水層",
    area: "293.8 m²",
    volume: "58.8 m³"
  });

  // 3F Columns (West & Center enclosed zone + East pergola columns)
  colPositions.forEach(([cx, cz], idx) => {
    add({
      name: `3F 鋼構/RC 柱 C${idx + 1}`,
      category: "Column",
      revitCategory: "OST_StructuralColumns",
      family: "結構柱: RC 600x600mm",
      level: "3F",
      box: [cx - 0.3, 7.6, cz - 0.3, 0.6, 3.8, 0.6],
      color: "#475569",
      material: "鋼筋混凝土",
      area: "9.1 m²",
      volume: "1.37 m³"
    });
  });

  // 3F Executive Meeting Room (West half: X -10 to +2)
  add({
    name: "3F 會議室北側外牆",
    category: "Wall",
    revitCategory: "OST_Walls",
    family: "基本牆: RC 外牆 200mm",
    level: "3F",
    box: [-10, 7.6, -7.1, 12.0, 3.8, 0.2],
    color: "#94a3b8",
    material: "清水模混凝土",
    area: "45.6 m²",
    volume: "9.1 m³"
  });
  add({
    name: "3F 會議室西側外牆",
    category: "Wall",
    revitCategory: "OST_Walls",
    family: "基本牆: RC 外牆 200mm",
    level: "3F",
    box: [-10.1, 7.6, -7, 0.2, 3.8, 14],
    color: "#94a3b8",
    material: "清水模混凝土",
    area: "53.2 m²",
    volume: "10.6 m³"
  });
  add({
    name: "3F 會議室南向玻璃帷幕",
    category: "Curtain",
    revitCategory: "OST_CurtainWallPanels",
    family: "帷幕牆: 鋁框複層 Low-E 玻璃",
    level: "3F",
    box: [-9.7, 7.6, 6.95, 11.7, 3.8, 0.1],
    color: "#38bdf8",
    opacity: 0.42,
    material: "Low-E 雙層玻璃",
    area: "44.5 m²",
    volume: "1.1 m³"
  });
  add({
    name: "3F 露台推拉門玻璃牆",
    category: "Curtain",
    revitCategory: "OST_CurtainWallPanels",
    family: "帷幕牆: 景觀落地門組",
    level: "3F",
    box: [1.95, 7.6, -6.8, 0.1, 3.8, 13.6],
    color: "#38bdf8",
    opacity: 0.42,
    material: "強化膠合玻璃",
    area: "51.7 m²",
    volume: "1.2 m³"
  });

  // 3F Terrace Deck & Glass Balustrade
  add({
    name: "3F 東側景觀木質露台地板",
    category: "Floor",
    revitCategory: "OST_Floors",
    family: "樓板: 塑木景觀架高地板",
    level: "3F",
    box: [2.1, 7.6, -6.9, 7.8, 0.12, 13.8],
    color: "#d97706",
    material: "防腐實木複合地板",
    area: "107.6 m²",
    volume: "12.9 m³"
  });
  add({
    name: "3F 露台玻璃安全護欄 (東)",
    category: "Curtain",
    revitCategory: "OST_StairsRailing",
    family: "欄杆: 夾膠強化玻璃欄杆 1100mm",
    level: "3F",
    box: [9.85, 7.72, -6.9, 0.08, 1.1, 13.8],
    color: "#7dd3fc",
    opacity: 0.55,
    material: "15mm 強化膠合玻璃",
    area: "15.2 m²",
    volume: "0.25 m³"
  });

  // 3F Conference Table & Roof Canopy
  add({
    name: "3F 決策會議大型橢圓桌",
    category: "Furniture",
    revitCategory: "OST_Furniture",
    family: "家具: 12人行政會議桌",
    level: "3F",
    box: [-6.8, 7.6, -1.2, 5.8, 0.78, 2.2],
    color: "#0f766e",
    material: "胡桃木實木 + 整合電源線槽",
    area: "12.8 m²",
    volume: "1.6 m³"
  });
  add({
    name: "屋頂層遮陽平頂結構板",
    category: "Floor",
    revitCategory: "OST_Roofs",
    family: "屋頂: RC 隔熱平屋頂",
    level: "3F",
    box: [-10.3, 11.4, -7.3, 12.6, 0.28, 14.6],
    color: "#94a3b8",
    material: "RC 隔熱防水屋頂",
    area: "184.0 m²",
    volume: "51.5 m³"
  });

  window.DEFAULT_BIM_PROJECT.elements = els;
})();
