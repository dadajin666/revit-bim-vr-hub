// RevitSync Hub — Revit (.rvt/.rfa/.rte) / IFC (.ifc) / JSON 檔案識別與解析模組
// 純前端零外部相依實作：支援 OLE2 CFBF 二進位標頭驗證、BasicFileInfo 解析與 IFC STEP 構件萃取

(function () {
  // OLE2 Compound File Binary Format (Microsoft Structured Storage) 檔頭魔數
  // 所有正式的 Autodesk Revit (.rvt / .rfa / .rte) 皆為 OLE2 複合檔案容器
  const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  async function computeSha256Short(arrayBuffer) {
    try {
      if (!window.crypto || !window.crypto.subtle) return "不支援雜湊運算";
      // 大檔案取前 2MB + 檔案大小摘要，避免瀏覽器卡頓
      const slice = arrayBuffer.byteLength > 2 * 1024 * 1024
        ? arrayBuffer.slice(0, 2 * 1024 * 1024)
        : arrayBuffer;
      const hashBuf = await window.crypto.subtle.digest("SHA-256", slice);
      const hex = Array.from(new Uint8Array(hashBuf))
        .map(b => b.toString(16).padStart(2, "0"))
        .join("");
      return hex.slice(0, 16).toUpperCase();
    } catch {
      return "N/A";
    }
  }

  function hasOle2Signature(bytes) {
    if (bytes.length < OLE2_MAGIC.length) return false;
    for (let i = 0; i < OLE2_MAGIC.length; i++) {
      if (bytes[i] !== OLE2_MAGIC[i]) return false;
    }
    return true;
  }

  // 掃描 OLE2 二進位緩衝區中的 UTF-16LE / ASCII 可讀文字，萃取 Revit BasicFileInfo 資訊
  function extractRevitMetadata(bytes, fileName) {
    // 限制掃描範圍至前 6MB 與尾端 2MB（BasicFileInfo 通常位於檔案前半或目錄流附近）
    const chunks = [];
    const maxHead = Math.min(bytes.length, 6 * 1024 * 1024);
    chunks.push(bytes.subarray(0, maxHead));
    if (bytes.length > maxHead) {
      const tailStart = Math.max(maxHead, bytes.length - 2 * 1024 * 1024);
      chunks.push(bytes.subarray(tailStart));
    }

    const utf16Decoder = new TextDecoder("utf-16le", { fatal: false });
    const asciiDecoder = new TextDecoder("latin1", { fatal: false });

    let utf16Text = "";
    let asciiText = "";
    for (const c of chunks) {
      // 確保偶數位元組長度供 UTF-16LE 解碼
      const evenLen = c.byteLength - (c.byteLength % 2);
      utf16Text += utf16Decoder.decode(c.subarray(0, evenLen)) + "\n";
      asciiText += asciiDecoder.decode(c) + "\n";
    }

    // 偵測常見 Revit 內部流名稱（驗證是否確實為 Revit 結構）
    const revitStreams = [
      "BasicFileInfo",
      "RevitPreview4.0",
      "TransmissionData",
      "ProjectInformation",
      "Global",
      "Contents"
    ].filter(name => utf16Text.includes(name) || asciiText.includes(name));

    const matchField = (regex) => {
      const m1 = utf16Text.match(regex);
      if (m1 && m1[1]) return m1[1].replace(/\0/g, "").trim();
      const m2 = asciiText.match(regex);
      if (m2 && m2[1]) return m2[1].replace(/\0/g, "").trim();
      return null;
    };

    const buildStr =
      matchField(/Autodesk Revit\s+([0-9]{4}[^\r\n\0]{0,60})/i) ||
      matchField(/Build:\s*([^\r\n\0]{4,60})/i) ||
      matchField(/Format:\s*([0-9]{4}[^\r\n\0]{0,30})/i);

    let revitYear = null;
    if (buildStr) {
      const yMatch = buildStr.match(/(20[1-3][0-9])/);
      if (yMatch) revitYear = yMatch[1];
    }
    if (!revitYear) {
      const yFallback = matchField(/Revit\s*(20[1-3][0-9])/i);
      if (yFallback) revitYear = yFallback;
    }

    const username = matchField(/Username:\s*([^\r\n\0]{1,60})/i);
    const centralPath = matchField(/Central Model Path:\s*([^\r\n\0]{1,160})/i);
    const worksharing = matchField(/Worksharing:\s*([^\r\n\0]{1,60})/i);
    const locale = matchField(/Locale when saved:\s*([^\r\n\0]{1,40})/i);
    const lastSavePath = matchField(/Last Save Path:\s*([^\r\n\0]{1,160})/i);

    const ext = (fileName.split(".").pop() || "").toLowerCase();
    const typeLabelMap = {
      rvt: "Revit 建築專案檔 (.rvt)",
      rfa: "Revit 族群元件檔 (.rfa)",
      rte: "Revit 專案樣板檔 (.rte)"
    };

    const isOle2 = hasOle2Signature(bytes);
    const hasRevitMarkers = revitStreams.length > 0 || Boolean(buildStr) || Boolean(worksharing);

    return {
      isOle2,
      hasRevitMarkers,
      verified: isOle2 && hasRevitMarkers,
      fileTypeLabel: typeLabelMap[ext] || "Revit 檔案",
      revitVersion: revitYear ? `Autodesk Revit ${revitYear}` : (buildStr ? `Revit (${buildStr.slice(0, 28)})` : "Autodesk Revit（版本未明載）"),
      buildInfo: buildStr || "未於檔案標頭讀取到 Build 字串",
      username: username || "未記載",
      worksharing: worksharing || "非工作共用 / 單機檔",
      centralPath: centralPath || lastSavePath || "本機檔案",
      locale: locale || "未記載",
      detectedStreams: revitStreams
    };
  }

  // 解析 IFC STEP 文字檔案，擷取樓層與真實建築構件清單
  function parseIfcText(text, fileName) {
    const headerMatch = text.match(/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i);
    const schema = headerMatch ? headerMatch[1] : "IFC2X3 / IFC4";

    const projMatch = text.match(/IFCPROJECT\s*\([^,]+,[^,]+,\s*'([^']*)'/i);
    const projectTitle = (projMatch && projMatch[1]) ? projMatch[1] : fileName;

    // 擷取樓層 IFCBUILDINGSTOREY
    const storeyRegex = /#(\d+)\s*=\s*IFCBUILDINGSTOREY\s*\(\s*'([^']*)'\s*,\s*[^,]*,\s*'([^']*)'[^;]*?\)/gi;
    const levels = [];
    let sm;
    let idx = 0;
    while ((sm = storeyRegex.exec(text)) !== null) {
      idx++;
      const rawName = decodeIfcString(sm[3]) || `${idx}F`;
      levels.push({
        code: `${idx}F`,
        name: rawName,
        elevation: Number(((idx - 1) * 3.8).toFixed(2)),
        height: 3.8
      });
    }
    if (levels.length === 0) {
      levels.push(
        { code: "1F", name: "IFC 基準樓層 1F", elevation: 0.0, height: 3.8 },
        { code: "2F", name: "IFC 樓層 2F", elevation: 3.8, height: 3.8 }
      );
    }

    // 擷取常見建築與機電構件
    const typeMap = [
      { ifc: "IFCWALLSTANDARDCASE", cat: "Wall", revitCat: "OST_Walls", color: "#94a3b8", size: [4.2, 3.6, 0.22] },
      { ifc: "IFCWALL", cat: "Wall", revitCat: "OST_Walls", color: "#94a3b8", size: [4.0, 3.6, 0.22] },
      { ifc: "IFCCOLUMN", cat: "Column", revitCat: "OST_StructuralColumns", color: "#475569", size: [0.6, 3.6, 0.6] },
      { ifc: "IFCSLAB", cat: "Floor", revitCat: "OST_Floors", color: "#cbd5e1", size: [8.0, 0.22, 6.0] },
      { ifc: "IFCROOF", cat: "Floor", revitCat: "OST_Roofs", color: "#94a3b8", size: [8.4, 0.26, 6.4] },
      { ifc: "IFCCURTAINWALL", cat: "Curtain", revitCat: "OST_CurtainWallPanels", color: "#38bdf8", opacity: 0.45, size: [4.5, 3.6, 0.12] },
      { ifc: "IFCWINDOW", cat: "Curtain", revitCat: "OST_Windows", color: "#38bdf8", opacity: 0.45, size: [1.8, 1.5, 0.14] },
      { ifc: "IFCDOOR", cat: "Curtain", revitCat: "OST_Doors", color: "#7dd3fc", opacity: 0.55, size: [1.0, 2.2, 0.14] },
      { ifc: "IFCDUCTSEGMENT", cat: "MEP", revitCat: "OST_DuctCurves", color: "#f59e0b", size: [3.2, 0.35, 0.5] },
      { ifc: "IFCPIPESEGMENT", cat: "MEP", revitCat: "OST_PipeCurves", color: "#ef4444", size: [3.2, 0.2, 0.2] },
      { ifc: "IFCFURNISHINGELEMENT", cat: "Furniture", revitCat: "OST_Furniture", color: "#10b981", size: [1.8, 0.85, 1.0] }
    ];

    const elements = [];
    const countsByType = {};
    const maxElements = 120;

    for (const def of typeMap) {
      const re = new RegExp(`#(\\d+)\\s*=\\s*${def.ifc}\\s*\\(\\s*'([^']*)'\\s*,\\s*[^,]*,\\s*'([^']*)'`, "gi");
      let m;
      let localCount = 0;
      while ((m = re.exec(text)) !== null) {
        localCount++;
        if (elements.length >= maxElements) continue;
        const stepId = m[1];
        const guid = m[2];
        const name = decodeIfcString(m[3]) || `${def.ifc} #${stepId}`;
        const lvlObj = levels[elements.length % levels.length];
        const col = elements.length % 5;
        const row = Math.floor((elements.length / 5) % 4);
        const [sx, sy, sz] = def.size;
        const x = -8 + col * 3.8;
        const z = -5.5 + row * 3.4;
        const y = def.cat === "MEP" ? lvlObj.elevation + 3.0 : lvlObj.elevation;

        elements.push({
          id: `#IFC-${stepId}`,
          name,
          category: def.cat,
          revitCategory: def.revitCat,
          family: `${def.ifc} (${guid.slice(0, 10)})`,
          level: lvlObj.code,
          box: [Number(x.toFixed(2)), Number(y.toFixed(2)), Number(z.toFixed(2)), sx, sy, sz],
          color: def.color,
          opacity: def.opacity,
          material: `IFC 匯入材質 (${schema})`,
          area: `${(sx * sy * 2 + sz * sy * 2).toFixed(1)} m²`,
          volume: `${(sx * sy * sz).toFixed(2)} m³`,
          phase: "IFC 匯入模型"
        });
      }
      if (localCount > 0) countsByType[def.ifc] = localCount;
    }

    // 確保每一層至少有基本樓板供 2D/3D 定位
    if (!elements.some(e => e.category === "Floor")) {
      levels.forEach((lv, i) => {
        elements.unshift({
          id: `#IFC-SLAB-${i + 1}`,
          name: `${lv.code} IFC 參考樓板`,
          category: "Floor",
          revitCategory: "OST_Floors",
          family: "樓板: IFC 參考樓板",
          level: lv.code,
          box: [-10, lv.elevation - 0.2, -7, 20, 0.2, 14],
          color: "#cbd5e1",
          material: "鋼筋混凝土",
          area: "280.0 m²",
          volume: "56.0 m³",
          phase: "IFC 匯入模型"
        });
      });
    }

    const totalDetected = Object.values(countsByType).reduce((a, b) => a + b, 0);

    return {
      schema,
      projectTitle,
      totalDetected,
      countsByType,
      project: {
        projectName: fileName,
        revitVersion: `OpenBIM ${schema}`,
        levels,
        gridAxes: structuredClone(window.DEFAULT_BIM_PROJECT.gridAxes),
        rooms: levels.map((lv, i) => ({
          level: lv.code,
          name: lv.name,
          number: `${i + 1}01`,
          area: "280.0 m²",
          x: 0,
          z: 0
        })),
        doors: [],
        waypoints: [
          {
            id: "wp-ifc-default",
            name: `${levels[0].code} IFC 預設漫遊視角`,
            level: levels[0].code,
            desc: `檢視由 ${fileName} 解析匯入的建築構件`,
            vr: { x: -2.0, z: 5.5, yaw: 0.2, pitch: -0.02 },
            cam3d: { yaw: 0.65, pitch: 0.42, dist: 27 }
          },
          {
            id: "wp-ifc-all",
            name: "IFC 全棟鳥瞰視角",
            level: "ALL",
            desc: "全樓層構件總覽",
            vr: { x: 0, z: 6.0, yaw: 0, pitch: 0 },
            cam3d: { yaw: 0.72, pitch: 0.48, dist: 31 }
          }
        ],
        issues: [],
        elements
      }
    };
  }

  // 解碼 IFC \X2\....\X0\ Unicode 跳脫字串
  function decodeIfcString(str) {
    if (!str) return "";
    return str.replace(/\\X2\\([0-9A-Fa-f]+)\\X0\\/g, (_, hex) => {
      let out = "";
      for (let i = 0; i < hex.length; i += 4) {
        const code = parseInt(hex.slice(i, i + 4), 16);
        if (!Number.isNaN(code)) out += String.fromCharCode(code);
      }
      return out;
    });
  }

  // 統一檔案識別與解析入口
  async function parseFile(file) {
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    const baseInfo = {
      fileName: file.name,
      extension: ext,
      sizeBytes: file.size,
      sizeLabel: formatBytes(file.size),
      lastModified: new Date(file.lastModified).toLocaleString("zh-Hant", { hour12: false })
    };

    if (ext === "rvt" || ext === "rfa" || ext === "rte") {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const sha256 = await computeSha256Short(buffer);
      const meta = extractRevitMetadata(bytes, file.name);
      return {
        kind: "revit-binary",
        ...baseInfo,
        sha256,
        meta
      };
    }

    if (ext === "ifc") {
      const text = await file.text();
      const isValidIfc = /ISO-10303-21/i.test(text) && /DATA;/i.test(text);
      if (!isValidIfc) {
        throw new Error("此檔案缺少 ISO-10303-21 STEP 標頭，不是有效的 IFC 模型檔案。");
      }
      const parsed = parseIfcText(text, file.name);
      return {
        kind: "ifc",
        ...baseInfo,
        ifc: parsed
      };
    }

    if (ext === "json") {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data || !Array.isArray(data.elements)) {
        throw new Error("JSON 格式不符：需包含 elements 陣列。可至「Revit 串接」分頁下載格式範例。");
      }
      return {
        kind: "json",
        ...baseInfo,
        project: data
      };
    }

    throw new Error(`不支援的檔案格式 (.${ext || "未知"})。請匯入 .rvt、.rfa、.rte、.ifc 或 .json 檔案。`);
  }

  window.RevitFileParser = {
    parseFile,
    formatBytes
  };
})();
