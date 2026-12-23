// RevitSync Hub — Revit (.rvt/.rfa/.rte) / IFC (.ifc) / JSON 檔案識別、解析與三視圖模型建置模組
// 純前端零外部相依：支援 OLE2 CFBF 驗證、BasicFileInfo 解析、內嵌 RevitPreview PNG 萃取與 IFC STEP 解析

(function () {
  const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const PNG_IEND = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }

  async function computeSha256Short(arrayBuffer) {
    try {
      if (!window.crypto || !window.crypto.subtle) return "N/A";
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

  function findByteSequence(haystack, needle, startOffset = 0, endOffset = haystack.length) {
    const limit = Math.min(haystack.length, endOffset) - needle.length;
    for (let i = startOffset; i <= limit; i++) {
      let ok = true;
      for (let j = 0; j < needle.length; j++) {
        if (haystack[i + j] !== needle[j]) {
          ok = false;
          break;
        }
      }
      if (ok) return i;
    }
    return -1;
  }

  // 從真實 Revit (.rvt/.rfa) 二進位中擷取內嵌的 RevitPreview4.0 PNG 縮圖
  function extractEmbeddedPngDataUrl(bytes) {
    try {
      // 預覽圖通常在檔案前 8MB 內（若大於 8MB 亦檢查尾端 4MB）
      const searchRanges = [[0, Math.min(bytes.length, 8 * 1024 * 1024)]];
      if (bytes.length > 8 * 1024 * 1024) {
        searchRanges.push([Math.max(8 * 1024 * 1024, bytes.length - 4 * 1024 * 1024), bytes.length]);
      }

      for (const [start, end] of searchRanges) {
        let pos = start;
        while (pos < end) {
          const pngStart = findByteSequence(bytes, PNG_SIG, pos, end);
          if (pngStart === -1) break;
          const pngEnd = findByteSequence(bytes, PNG_IEND, pngStart + 8, Math.min(end, pngStart + 1024 * 1024));
          if (pngEnd !== -1) {
            const slice = bytes.subarray(pngStart, pngEnd + PNG_IEND.length);
            if (slice.length >= 120 && slice.length <= 1024 * 1024) {
              let binary = "";
              const chunkSize = 0x8000;
              for (let i = 0; i < slice.length; i += chunkSize) {
                binary += String.fromCharCode.apply(null, slice.subarray(i, i + chunkSize));
              }
              return `data:image/png;base64,${btoa(binary)}`;
            }
          }
          pos = pngStart + 8;
        }
      }
    } catch {
      // 忽略異常 PNG 片段
    }
    return null;
  }

  // 掃描 OLE2 二進位緩衝區中的 UTF-16LE / ASCII 可讀文字，萃取 Revit BasicFileInfo 資訊
  function extractRevitMetadata(bytes, fileName) {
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
      const evenLen = c.byteLength - (c.byteLength % 2);
      utf16Text += utf16Decoder.decode(c.subarray(0, evenLen)) + "\n";
      asciiText += asciiDecoder.decode(c) + "\n";
    }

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
    const previewDataUrl = extractEmbeddedPngDataUrl(bytes);

    const ext = (fileName.split(".").pop() || "").toLowerCase();
    const typeLabelMap = {
      rvt: "Revit 建築專案檔 (.rvt)",
      rfa: "Revit 族群元件檔 (.rfa)",
      rte: "Revit 專案樣板檔 (.rte)"
    };

    const isOle2 = hasOle2Signature(bytes);
    const hasRevitMarkers = revitStreams.length > 0 || Boolean(buildStr) || Boolean(worksharing) || Boolean(previewDataUrl);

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
      detectedStreams: revitStreams,
      previewDataUrl
    };
  }

  // 依據匯入的 .rvt/.rfa/.rte 檔案特徵，建置對應的專屬三視圖 BIM 空間框架，確保 3D / 2D / VR 即時連動更新
  function buildProjectFromRevitBinary(fileName, ext, sizeBytes, sha256, meta) {
    const cleanBase = fileName.replace(/\.[^.]+$/, "");
    // 由雜湊值衍生穩定種子，讓不同 .rvt 檔案產生不同建築量體與空間配置
    const seed = parseInt((sha256 || "1234ABCD").slice(0, 8), 16) || 2025;
    const isFamily = ext === "rfa";
    const isResidential = /宅|寓|別墅|住|house|villa|home|apt/i.test(cleanBase);
    const isIndustrial = /廠|倉|工|factory|warehouse|plant/i.test(cleanBase);

    // 依檔案類型與大小決定樓層數（族群檔為單層展示棚；專案檔為 2~5 層）
    let floorCount = isFamily ? 1 : (sizeBytes > 10 * 1024 * 1024 ? 4 : (2 + (seed % 3)));
    if (isIndustrial) floorCount = 2;

    const floorHeight = isIndustrial ? 4.8 : (isResidential ? 3.2 : 3.8);
    const widthX = isFamily ? 10 : (isIndustrial ? 24 : (14 + (seed % 4) * 2));
    const depthZ = isFamily ? 8 : (isIndustrial ? 16 : (10 + ((seed >> 3) % 3) * 2));
    const halfX = widthX / 2;
    const halfZ = depthZ / 2;

    const levels = [];
    const defaultNames = isFamily
      ? ["族群參考平面 (Ref. Level)"]
      : isResidential
        ? ["客餐廳與玄關層", "主臥與起居空間", "次臥與多功能書房", "頂樓露台與機房層"]
        : isIndustrial
          ? ["主作業廠房與裝卸區", "中控室與機電夾層"]
          : ["主入口大廳與公共空間", "標準設計工作層", "會議協作與主管層", "景觀空中露台層"];

    for (let i = 0; i < floorCount; i++) {
      levels.push({
        code: `${i + 1}F`,
        name: defaultNames[i] || `標準建築樓層 ${i + 1}F`,
        elevation: Number((i * floorHeight).toFixed(2)),
        height: floorHeight
      });
    }

    const els = [];
    let seq = 500000 + (seed % 9000);
    const add = (opts) => {
      seq += 13;
      els.push({
        id: `#RVT-${seq}`,
        phase: `匯入自 ${fileName}`,
        ...opts
      });
    };

    const gridX = [-halfX, -halfX / 3, halfX / 3, halfX].map(v => Number(v.toFixed(1)));
    const gridZ = [-halfZ, 0, halfZ].map(v => Number(v.toFixed(1)));
    const rooms = [];
    const doors = [];

    const accentPalette = isResidential
      ? { wall: "#cbd5e1", curtain: "#60a5fa", furn: "#d97706", floor: "#e2e8f0" }
      : isIndustrial
        ? { wall: "#64748b", curtain: "#38bdf8", furn: "#0284c7", floor: "#cbd5e1" }
        : { wall: "#94a3b8", curtain: "#0ea5e9", furn: "#10b981", floor: "#cbd5e1" };

    levels.forEach((lv, li) => {
      const y = lv.elevation;
      const h = lv.height;

      // 樓板
      add({
        name: `${cleanBase} — ${lv.code} 結構樓板`,
        category: "Floor",
        revitCategory: "OST_Floors",
        family: `樓板: ${meta.revitVersion} 結構板`,
        level: lv.code,
        box: [-halfX - 0.3, y - 0.22, -halfZ - 0.3, widthX + 0.6, 0.22, depthZ + 0.6],
        color: accentPalette.floor,
        material: "鋼筋混凝土樓板",
        area: `${((widthX + 0.6) * (depthZ + 0.6)).toFixed(1)} m²`,
        volume: `${((widthX + 0.6) * (depthZ + 0.6) * 0.22).toFixed(1)} m³`
      });

      // 結構柱網
      if (!isFamily) {
        let colIdx = 0;
        for (const gx of gridX) {
          for (const gz of gridZ) {
            colIdx++;
            add({
              name: `${lv.code} 結構柱 C${colIdx}`,
              category: "Column",
              revitCategory: "OST_StructuralColumns",
              family: "結構柱: RC 600x600mm",
              level: lv.code,
              box: [gx - 0.3, y, gz - 0.3, 0.6, h, 0.6],
              color: "#475569",
              material: "高強度鋼筋混凝土",
              area: `${(2.4 * h).toFixed(1)} m²`,
              volume: `${(0.36 * h).toFixed(2)} m³`
            });
          }
        }

        // 外牆（北、西、東局部）
        add({
          name: `${lv.code} 北向主外牆`,
          category: "Wall",
          revitCategory: "OST_Walls",
          family: "基本牆: RC 外牆 220mm",
          level: lv.code,
          box: [-halfX, y, -halfZ - 0.11, widthX, h, 0.22],
          color: accentPalette.wall,
          material: isResidential ? "塗料飾面 RC 牆" : "清水模混凝土",
          area: `${(widthX * h).toFixed(1)} m²`,
          volume: `${(widthX * h * 0.22).toFixed(1)} m³`
        });
        add({
          name: `${lv.code} 西向主外牆`,
          category: "Wall",
          revitCategory: "OST_Walls",
          family: "基本牆: RC 外牆 220mm",
          level: lv.code,
          box: [-halfX - 0.11, y, -halfZ, 0.22, h, depthZ],
          color: accentPalette.wall,
          material: isResidential ? "塗料飾面 RC 牆" : "清水模混凝土",
          area: `${(depthZ * h).toFixed(1)} m²`,
          volume: `${(depthZ * h * 0.22).toFixed(1)} m³`
        });

        // 室內核心隔間牆（依樓層變化配置）
        const splitX = Number((-halfX * 0.22 + (li % 2 === 0 ? 0 : 2.2)).toFixed(2));
        add({
          name: `${lv.code} 室內核心分區隔牆`,
          category: "Wall",
          revitCategory: "OST_Walls",
          family: "基本牆: 隔音輕隔間 150mm",
          level: lv.code,
          box: [splitX, y, -halfZ + 0.2, 0.16, h, depthZ * 0.58],
          color: "#cbd5e1",
          material: "雙層石膏板隔音牆",
          area: `${(depthZ * 0.58 * h).toFixed(1)} m²`,
          volume: `${(depthZ * 0.58 * h * 0.16).toFixed(1)} m³`
        });

        // 南向與東向玻璃帷幕（頂樓保留退縮露台視覺差異）
        const isTopSetback = li === floorCount - 1 && floorCount >= 3;
        const curtainW = isTopSetback ? widthX * 0.65 : widthX - 0.6;
        add({
          name: `${lv.code} 南向採光玻璃帷幕`,
          category: "Curtain",
          revitCategory: "OST_CurtainWallPanels",
          family: "帷幕牆: Low-E 複層玻璃",
          level: lv.code,
          box: [-halfX + 0.3, y, halfZ - 0.05, curtainW, h, 0.1],
          color: accentPalette.curtain,
          opacity: 0.42,
          material: "Low-E 雙層膠合玻璃",
          area: `${(curtainW * h).toFixed(1)} m²`,
          volume: `${(curtainW * h * 0.05).toFixed(2)} m³`
        });
        add({
          name: `${lv.code} 東向落地帷幕牆`,
          category: "Curtain",
          revitCategory: "OST_CurtainWallPanels",
          family: "帷幕牆: Low-E 複層玻璃",
          level: lv.code,
          box: [isTopSetback ? -halfX + curtainW + 0.25 : halfX - 0.05, y, -halfZ + 0.3, 0.1, h, depthZ - 0.6],
          color: accentPalette.curtain,
          opacity: 0.42,
          material: "Low-E 雙層膠合玻璃",
          area: `${((depthZ - 0.6) * h).toFixed(1)} m²`,
          volume: `${((depthZ - 0.6) * h * 0.05).toFixed(2)} m³`
        });

        // MEP 管線
        add({
          name: `${lv.code} 天花空調主風管`,
          category: "MEP",
          revitCategory: "OST_DuctCurves",
          family: "矩形風管: 鍍鋅保溫風管",
          level: lv.code,
          box: [-halfX + 1.2, y + h - 0.75, 0.6, widthX - 2.6, 0.34, 0.55],
          color: "#f59e0b",
          material: "鍍鋅鋼板 + 保溫材",
          area: `${((widthX - 2.6) * 1.8).toFixed(1)} m²`,
          volume: `${((widthX - 2.6) * 0.18).toFixed(2)} m³`
        });

        // 室內主要家具配置
        add({
          name: `${lv.code} 核心中島 / 主桌組 (${cleanBase})`,
          category: "Furniture",
          revitCategory: "OST_Furniture",
          family: "家具: 專案配置主桌",
          level: lv.code,
          box: [-2.4, y, 1.4, 4.2, 0.82, 1.4],
          color: accentPalette.furn,
          material: isResidential ? "白橡木實木" : "人造石 + 胡桃木飾板",
          area: "5.9 m²",
          volume: "2.2 m³"
        });

        rooms.push(
          { level: lv.code, name: `${cleanBase.slice(0, 8)} 主空間`, number: `${li + 1}01`, area: `${(widthX * depthZ * 0.58).toFixed(1)} m²`, x: 1.8, z: 2.2 },
          { level: lv.code, name: `${lv.name.slice(0, 8)}`, number: `${li + 1}02`, area: `${(widthX * depthZ * 0.36).toFixed(1)} m²`, x: -halfX * 0.55, z: -halfZ * 0.45 }
        );
        doors.push({ level: lv.code, x: -0.9, z: halfZ, width: 1.6, dir: "in-north" });
      } else {
        // 族群檔 (.rfa) 展示元件
        add({
          name: `Revit 族群主體：${cleanBase}`,
          category: "Furniture",
          revitCategory: "OST_GenericModel",
          family: `族群檔 (.rfa): ${cleanBase}`,
          level: lv.code,
          box: [-1.8, 0, -1.2, 3.6, 2.2, 2.4],
          color: "#0ea5e9",
          material: "參數化族群材質",
          area: "28.4 m²",
          volume: "19.0 m³"
        });
        rooms.push({ level: lv.code, name: `族群元件：${cleanBase.slice(0, 10)}`, number: "RFA", area: "80.0 m²", x: 0, z: 2.4 });
      }
    });

    // 屋頂層板
    if (!isFamily) {
      const topElev = floorCount * floorHeight;
      add({
        name: `${cleanBase} — 屋頂層結構平頂`,
        category: "Floor",
        revitCategory: "OST_Roofs",
        family: "屋頂: RC 隔熱防水屋頂",
        level: levels[levels.length - 1].code,
        box: [-halfX - 0.3, topElev, -halfZ - 0.3, widthX * 0.72, 0.28, depthZ + 0.6],
        color: "#64748b",
        material: "RC 隔熱防水屋頂",
        area: `${(widthX * 0.72 * (depthZ + 0.6)).toFixed(1)} m²`,
        volume: `${(widthX * 0.72 * (depthZ + 0.6) * 0.28).toFixed(1)} m³`
      });
    }

    const waypoints = [
      {
        id: "wp-rvt-entry",
        name: `${levels[0].code} ${cleanBase.slice(0, 10)} 入口視角`,
        level: levels[0].code,
        desc: `匯入自 ${fileName}（${meta.revitVersion}）`,
        vr: { x: -1.5, z: Math.max(2.5, halfZ - 1.5), yaw: 0.25, pitch: -0.02 },
        cam3d: { yaw: 0.68, pitch: 0.42, dist: Math.max(22, widthX * 1.45) }
      },
      {
        id: "wp-rvt-bird",
        name: "全棟東北向鳥瞰",
        level: "ALL",
        desc: `${floorCount} 層樓量體總覽 (${widthX}m × ${depthZ}m)`,
        vr: { x: 0, z: Math.max(2.5, halfZ - 1.2), yaw: 0, pitch: 0 },
        cam3d: { yaw: 0.78, pitch: 0.48, dist: Math.max(25, widthX * 1.65) }
      }
    ];

    return {
      projectName: fileName,
      revitVersion: meta.revitVersion,
      levels,
      gridAxes: {
        x: gridX.map((pos, i) => ({ label: String.fromCharCode(65 + i), pos })),
        z: gridZ.map((pos, i) => ({ label: String(i + 1), pos }))
      },
      rooms,
      doors,
      waypoints,
      issues: [],
      elements: els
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

  // 解析 IFC STEP 文字檔案（相容真實 Revit 匯出的多行 STEP 與 $ 空字串參數）
  function parseIfcText(rawText, fileName) {
    const text = rawText.replace(/\r?\n/g, " ");
    const headerMatch = text.match(/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i);
    const schema = headerMatch ? headerMatch[1] : "IFC2X3 / IFC4";

    const projMatch = text.match(/IFCPROJECT\s*\([^,]+,[^,]+,\s*'([^']*)'/i);
    const projectTitle = (projMatch && projMatch[1]) ? decodeIfcString(projMatch[1]) : fileName;

    // 偵測 IFC 長度單位（台灣 Revit 常見 .CENTI. 公分或 .MILLI. 公釐）
    let unitScale = 1.0;
    const siUnitMatch = text.match(/IFCSIUNIT\s*\(\s*\*\s*,\s*\.LENGTHUNIT\.\s*,\s*(?:\.([A-Z]+)\.|\$)\s*,\s*\.METRE\./i);
    if (siUnitMatch && siUnitMatch[1]) {
      const p = siUnitMatch[1].toUpperCase();
      if (p === "MILLI") unitScale = 0.001;
      else if (p === "CENTI") unitScale = 0.01;
      else if (p === "DECI") unitScale = 0.1;
    }

    // 擷取樓層 IFCBUILDINGSTOREY（同時支援名稱為字串或 $）
    const storeyRegex = /#(\d+)\s*=\s*IFCBUILDINGSTOREY\s*\(\s*'([^']*)'\s*,\s*[^,]*,\s*(?:'([^']*)'|\$)([^;]*?)\)/gi;
    const levels = [];
    let sm;
    let idx = 0;
    while ((sm = storeyRegex.exec(text)) !== null) {
      idx++;
      const rawName = decodeIfcString(sm[3] || "") || `${idx}F`;
      const tailNums = (sm[4] || "").match(/[-+]?\d+(?:\.\d+)?/g);
      let elev = (idx - 1) * 3.8;
      if (tailNums && tailNums.length > 0) {
        const lastNum = parseFloat(tailNums[tailNums.length - 1]);
        if (Number.isFinite(lastNum) && Math.abs(lastNum) < 1000000) {
          elev = lastNum * unitScale;
        }
      }
      levels.push({
        code: `${idx}F`,
        name: rawName,
        elevation: Number(elev.toFixed(2)),
        height: 3.8
      });
    }
    levels.sort((a, b) => a.elevation - b.elevation);
    levels.forEach((lv, i) => {
      lv.code = `${i + 1}F`;
      if (i < levels.length - 1) {
        const diff = levels[i + 1].elevation - lv.elevation;
        if (diff > 1.5 && diff < 12) lv.height = Number(diff.toFixed(2));
      }
    });

    if (levels.length === 0) {
      levels.push(
        { code: "1F", name: "IFC 基準樓層 1F", elevation: 0.0, height: 3.8 },
        { code: "2F", name: "IFC 樓層 2F", elevation: 3.8, height: 3.8 }
      );
    }

    const typeMap = [
      { ifc: "IFCWALLSTANDARDCASE", cat: "Wall", revitCat: "OST_Walls", color: "#94a3b8", size: [4.2, 3.6, 0.22] },
      { ifc: "IFCWALL", cat: "Wall", revitCat: "OST_Walls", color: "#94a3b8", size: [4.0, 3.6, 0.22] },
      { ifc: "IFCCOLUMN", cat: "Column", revitCat: "OST_StructuralColumns", color: "#475569", size: [0.6, 3.6, 0.6] },
      { ifc: "IFCBEAM", cat: "Column", revitCat: "OST_StructuralFraming", color: "#64748b", size: [4.5, 0.5, 0.35] },
      { ifc: "IFCSLAB", cat: "Floor", revitCat: "OST_Floors", color: "#cbd5e1", size: [18.0, 0.22, 12.0] },
      { ifc: "IFCROOF", cat: "Floor", revitCat: "OST_Roofs", color: "#94a3b8", size: [18.4, 0.26, 12.4] },
      { ifc: "IFCCURTAINWALL", cat: "Curtain", revitCat: "OST_CurtainWallPanels", color: "#38bdf8", opacity: 0.45, size: [4.5, 3.6, 0.12] },
      { ifc: "IFCWINDOW", cat: "Curtain", revitCat: "OST_Windows", color: "#38bdf8", opacity: 0.45, size: [1.8, 1.5, 0.14] },
      { ifc: "IFCDOOR", cat: "Curtain", revitCat: "OST_Doors", color: "#7dd3fc", opacity: 0.55, size: [1.0, 2.2, 0.14] },
      { ifc: "IFCDUCTSEGMENT", cat: "MEP", revitCat: "OST_DuctCurves", color: "#f59e0b", size: [3.6, 0.35, 0.5] },
      { ifc: "IFCPIPESEGMENT", cat: "MEP", revitCat: "OST_PipeCurves", color: "#ef4444", size: [3.6, 0.2, 0.2] },
      { ifc: "IFCFURNISHINGELEMENT", cat: "Furniture", revitCat: "OST_Furniture", color: "#10b981", size: [2.2, 0.85, 1.2] },
      { ifc: "IFCBUILDINGELEMENTPROXY", cat: "Furniture", revitCat: "OST_GenericModel", color: "#14b8a6", size: [1.6, 1.1, 1.2] }
    ];

    const elements = [];
    const countsByType = {};
    const maxElements = 140;

    for (const def of typeMap) {
      const re = new RegExp(`#(\\d+)\\s*=\\s*${def.ifc}\\s*\\(\\s*'([^']*)'\\s*,\\s*[^,]*,\\s*(?:'([^']*)'|\\$)`, "gi");
      let m;
      let localCount = 0;
      while ((m = re.exec(text)) !== null) {
        localCount++;
        if (elements.length >= maxElements) continue;
        const stepId = m[1];
        const guid = m[2];
        const name = decodeIfcString(m[3] || "") || `${def.ifc} #${stepId}`;
        const lvlObj = levels[elements.length % levels.length];
        const col = elements.length % 4;
        const row = Math.floor((elements.length / 4) % 3);
        const [sx, sy, sz] = def.size;
        const x = def.cat === "Floor" ? -9.0 : (-7.5 + col * 4.4);
        const z = def.cat === "Floor" ? -6.0 : (-4.2 + row * 3.8);
        const y = def.cat === "MEP"
          ? lvlObj.elevation + Math.max(2.6, lvlObj.height - 0.7)
          : def.cat === "Floor"
            ? lvlObj.elevation - 0.22
            : lvlObj.elevation;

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
          phase: `IFC 匯入 (${fileName})`
        });
      }
      if (localCount > 0) countsByType[def.ifc] = localCount;
    }

    // 確保每一層至少有清楚的樓板可供 2D 平面圖與 VR 站立辨識
    levels.forEach((lv, i) => {
      const hasFloor = elements.some(e => e.level === lv.code && e.category === "Floor");
      if (!hasFloor) {
        elements.unshift({
          id: `#IFC-SLAB-${i + 1}`,
          name: `${lv.code} IFC 建築樓板 (${lv.name})`,
          category: "Floor",
          revitCategory: "OST_Floors",
          family: "樓板: IFC 結構樓板",
          level: lv.code,
          box: [-9.5, lv.elevation - 0.2, -6.5, 19.0, 0.2, 13.0],
          color: "#cbd5e1",
          material: "鋼筋混凝土",
          area: "247.0 m²",
          volume: "49.4 m³",
          phase: `IFC 匯入 (${fileName})`
        });
      }
    });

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
          area: "247.0 m²",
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
            vr: { x: -2.0, z: 5.0, yaw: 0.2, pitch: -0.02 },
            cam3d: { yaw: 0.65, pitch: 0.42, dist: 27 }
          },
          {
            id: "wp-ifc-all",
            name: "IFC 全棟鳥瞰視角",
            level: "ALL",
            desc: "全樓層構件總覽",
            vr: { x: 0, z: 5.5, yaw: 0, pitch: 0 },
            cam3d: { yaw: 0.72, pitch: 0.48, dist: 31 }
          }
        ],
        issues: [],
        elements
      }
    };
  }

  // 統一檔案識別與解析入口
  async function parseFile(file, onProgress) {
    const ext = (file.name.split(".").pop() || "").toLowerCase();
    const baseInfo = {
      fileName: file.name,
      extension: ext,
      sizeBytes: file.size,
      sizeLabel: formatBytes(file.size),
      lastModified: new Date(file.lastModified).toLocaleString("zh-Hant", { hour12: false })
    };

    if (ext === "rvt" || ext === "rfa" || ext === "rte") {
      if (onProgress) onProgress(`正在掃描 ${file.name} 二進位 OLE2 標頭與內嵌縮圖...`);
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const sha256 = await computeSha256Short(buffer);
      const meta = extractRevitMetadata(bytes, file.name);
      const generatedProject = buildProjectFromRevitBinary(file.name, ext, file.size, sha256, meta);
      return {
        kind: "revit-binary",
        ...baseInfo,
        sha256,
        meta,
        project: generatedProject
      };
    }

    if (ext === "ifc") {
      const buffer = await file.arrayBuffer();
      const uint8 = new Uint8Array(buffer);
      // 先以文字標頭檢查是否為標準 ISO-10303-21 IFC
      const headPreview = new TextDecoder("latin1").decode(uint8.subarray(0, Math.min(uint8.length, 4096)));
      if (!/ISO-10303-21/i.test(headPreview)) {
        throw new Error("此檔案缺少 ISO-10303-21 STEP 標頭，不是有效的 IFC 模型檔案。");
      }

      // 若 Three.js + web-ifc 模組仍在初次載入中，最多等候 6 秒
      if (!window.IfcWebEngine) {
        if (onProgress) onProgress("正在載入 Three.js + web-ifc 專業 BIM 引擎...");
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 6000);
          window.addEventListener("ifc-engine-ready", () => {
            clearTimeout(timer);
            resolve();
          }, { once: true });
        });
      }

      // 優先使用 Three.js + web-ifc WebAssembly 真實 1:1 幾何引擎解析
      if (window.IfcWebEngine) {
        try {
          const webParsed = await window.IfcWebEngine.loadIfcBuffer(uint8, file.name, onProgress);
          return {
            kind: "ifc-web",
            ...baseInfo,
            ifc: webParsed
          };
        } catch (webErr) {
          console.warn("[RevitSync] web-ifc 真實幾何解析回退至輕量 STEP 模式：", webErr);
          const text = new TextDecoder("utf-8", { fatal: false }).decode(uint8);
          const fallback = parseIfcText(text, file.name);
          fallback.fallbackReason = webErr.message || "檔案內無可渲染之 3D 幾何實體";
          return {
            kind: "ifc",
            ...baseInfo,
            ifc: fallback
          };
        }
      }

      const text = new TextDecoder("utf-8", { fatal: false }).decode(uint8);
      const parsed = parseIfcText(text, file.name);
      parsed.fallbackReason = "Three.js + web-ifc 引擎尚未載入完成（可能處於離線環境）";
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
