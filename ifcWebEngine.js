// RevitSync Hub — Three.js + web-ifc 真實 1:1 OpenBIM IFC 幾何引擎
// 支援真實 IFC2X3 / IFC4 / IFC4X3 三角網格、開洞、斜牆、樓梯、3D 剖面裁切、2D 正交平面剖切與 VR 漫遊

import * as THREE from "https://cdn.jsdelivr.net/npm/three@0.169.0/build/three.module.js";
import * as WebIFC from "https://cdn.jsdelivr.net/npm/web-ifc@0.0.57/web-ifc-api.js";

const WASM_CDN_BASE = "https://cdn.jsdelivr.net/npm/web-ifc@0.0.57/";

// 過濾不應遮擋建築本體的空間輔助與開洞虛體
const IGNORED_IFC_TYPES = new Set([
  "IFCSPACE",
  "IFCOPENINGELEMENT",
  "IFCOPENINGSTANDARDCASE",
  "IFCANNOTATION",
  "IFCGRID",
  "IFCVIRTUALELEMENT"
]);

function mapIfcTypeToCategory(typeName) {
  const t = (typeName || "").toUpperCase();
  if (t.includes("WALL") && !t.includes("CURTAIN")) {
    return { category: "Wall", revitCategory: "OST_Walls" };
  }
  if (t.includes("CURTAIN") || t.includes("WINDOW") || t.includes("DOOR") || t.includes("PLATE") || t.includes("RAILING") || t.includes("SHADING")) {
    const rc = t.includes("WINDOW") ? "OST_Windows" : t.includes("DOOR") ? "OST_Doors" : "OST_CurtainWallPanels";
    return { category: "Curtain", revitCategory: rc };
  }
  if (t.includes("COLUMN") || t.includes("BEAM") || t.includes("MEMBER") || t.includes("FOOTING") || t.includes("PILE")) {
    const rc = t.includes("BEAM") ? "OST_StructuralFraming" : "OST_StructuralColumns";
    return { category: "Column", revitCategory: rc };
  }
  if (t.includes("SLAB") || t.includes("ROOF") || t.includes("STAIR") || t.includes("RAMP") || t.includes("COVERING") || t.includes("SITE")) {
    const rc = t.includes("ROOF") ? "OST_Roofs" : t.includes("STAIR") ? "OST_Stairs" : "OST_Floors";
    return { category: "Floor", revitCategory: rc };
  }
  if (
    t.includes("DUCT") || t.includes("PIPE") || t.includes("FLOW") ||
    t.includes("DISTRIBUTION") || t.includes("TERMINAL") || t.includes("SANITARY") ||
    t.includes("LIGHT") || t.includes("CABLE") || t.includes("ELECTRIC") || t.includes("PUMP")
  ) {
    return { category: "MEP", revitCategory: "OST_MechanicalEquipment" };
  }
  return { category: "Furniture", revitCategory: "OST_Furniture" };
}

function decodeIfcStepString(str) {
  if (!str || typeof str !== "string") return "";
  return str.replace(/\\X2\\([0-9A-Fa-f]+)\\X0\\/g, (_, hex) => {
    let out = "";
    for (let i = 0; i < hex.length; i += 4) {
      const code = parseInt(hex.slice(i, i + 4), 16);
      if (!Number.isNaN(code)) out += String.fromCharCode(code);
    }
    return out;
  });
}

function rgbToHex(r, g, b) {
  const toByte = v => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, "0");
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

class IfcWebEngine {
  constructor() {
    this.ifcApi = null;
    this.initPromise = null;
    this.active = false;

    // 單一共用離屏 WebGLRenderer，可零衝突 Blit 至既有的 3D / 2D / VR Canvas
    this.glCanvas = document.createElement("canvas");
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.glCanvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance"
    });
    this.renderer.localClippingEnabled = true;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene = new THREE.Scene();
    this.modelRoot = new THREE.Group();
    this.scene.add(this.modelRoot);

    // 建築照明配置
    this.hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffffff, 1.15);
    this.sunLight.position.set(40, 75, 45);
    this.scene.add(this.sunLight);

    this.fillLight = new THREE.DirectionalLight(0xbae6fd, 0.45);
    this.fillLight.position.set(-45, 35, -35);
    this.scene.add(this.fillLight);

    this.gridHelper = new THREE.GridHelper(60, 30, 0x475569, 0x1e293b);
    this.gridHelper.position.y = -0.02;
    this.scene.add(this.gridHelper);

    this.cam3d = new THREE.PerspectiveCamera(45, 1, 0.1, 2000);
    this.camVr = new THREE.PerspectiveCamera(68, 1, 0.08, 1500);
    this.cam2d = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 1000);

    this.clipTopPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 999);
    this.clipBottomPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 999);

    this.raycaster = new THREE.Raycaster();
    this.elementGroups = new Map(); // el.id -> { group, meshes, origBox, category, level }
    this.allPickableMeshes = [];
    this.modelBounds = null;
    this.lastSyncSig = "";
  }

  async ensureIfcApi() {
    if (this.ifcApi) return this.ifcApi;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const api = new WebIFC.IfcAPI();
        api.SetWasmPath(WASM_CDN_BASE, true);
        await api.Init();
        this.ifcApi = api;
        return api;
      })();
    }
    return this.initPromise;
  }

  clearModel() {
    this.active = false;
    this.allPickableMeshes = [];
    for (const entry of this.elementGroups.values()) {
      for (const m of entry.meshes) {
        if (m.geometry) m.geometry.dispose();
        if (m.material) m.material.dispose();
      }
    }
    this.elementGroups.clear();
    while (this.modelRoot.children.length > 0) {
      this.modelRoot.remove(this.modelRoot.children[0]);
    }
    this.modelBounds = null;
  }

  // 解析真實 IFC 檔案：建立 Three.js 真實三角網格並同步產出專案結構（樓層、構件清單與邊界）
  async loadIfcBuffer(uint8Array, fileName, onProgress) {
    if (onProgress) onProgress("正在初始化 web-ifc WebAssembly 核心...");
    const ifcApi = await this.ensureIfcApi();

    if (onProgress) onProgress("正在解析 IFC 結構與真實 3D 三角網格...");
    const modelID = ifcApi.OpenModel(uint8Array, {
      COORDINATE_TO_ORIGIN: true,
      CIRCLE_SEGMENTS: 12
    });

    if (modelID < 0) {
      throw new Error("web-ifc 無法開啟此 IFC 檔案，請確認檔案是否完整。");
    }

    try {
      const schema = ifcApi.GetModelSchema(modelID) || "IFC4";

      // 0. 偵測 IFC 原始長度單位（台灣 Revit 常見公分 .CENTI. 或公釐 .MILLI.）
      let lengthUnitScale = 1.0;
      try {
        const unitIDs = ifcApi.GetLineIDsWithType(modelID, WebIFC.IFCSIUNIT);
        for (let i = 0; i < unitIDs.size(); i++) {
          const u = ifcApi.GetLine(modelID, unitIDs.get(i));
          const unitType = String(u?.UnitType?.value || "").toUpperCase();
          const nameVal = String(u?.Name?.value || "").toUpperCase();
          if (unitType === "LENGTHUNIT" && nameVal === "METRE") {
            const prefix = String(u?.Prefix?.value || "").toUpperCase();
            if (prefix === "MILLI") lengthUnitScale = 0.001;
            else if (prefix === "CENTI") lengthUnitScale = 0.01;
            else if (prefix === "DECI") lengthUnitScale = 0.1;
            else lengthUnitScale = 1.0;
            break;
          }
        }
      } catch {
        // 保留預設 1.0
      }

      // 1. 讀取真實樓層 IFCBUILDINGSTOREY（精準換算為公尺）
      const storeyMetaMap = new Map(); // storeyExpressID -> storey obj
      const storeyList = [];
      try {
        const storeyIDs = ifcApi.GetLineIDsWithType(modelID, WebIFC.IFCBUILDINGSTOREY);
        for (let i = 0; i < storeyIDs.size(); i++) {
          const sid = storeyIDs.get(i);
          const line = ifcApi.GetLine(modelID, sid);
          const rawName = decodeIfcStepString(line?.Name?.value || line?.LongName?.value || "") || `樓層 ${i + 1}`;
          let elev = typeof line?.Elevation?.value === "number" ? line.Elevation.value * lengthUnitScale : 0;
          const sObj = { expressID: sid, rawName, elevation: elev };
          storeyList.push(sObj);
          storeyMetaMap.set(sid, sObj);
        }
      } catch {
        // 忽略無樓層定義的 IFC 檔
      }

      storeyList.sort((a, b) => a.elevation - b.elevation);
      const levels = storeyList.map((s, i) => {
        const nextElev = i < storeyList.length - 1 ? storeyList[i + 1].elevation : s.elevation + 3.6;
        const height = Math.max(2.4, Math.min(12, nextElev - s.elevation || 3.6));
        const code = `${i + 1}F`;
        s.code = code;
        return {
          code,
          name: s.rawName,
          elevation: Number(s.elevation.toFixed(2)),
          height: Number(height.toFixed(2)),
          expressID: s.expressID
        };
      });

      // 2. 建立構件 -> 所屬樓層對應表（IFCRELCONTAINEDINSPATIALSTRUCTURE + IFCRELAGGREGATES）
      const elemToStoreyCode = new Map();
      try {
        const relContained = ifcApi.GetLineIDsWithType(modelID, WebIFC.IFCRELCONTAINEDINSPATIALSTRUCTURE);
        for (let i = 0; i < relContained.size(); i++) {
          const rel = ifcApi.GetLine(modelID, relContained.get(i));
          const structId = rel?.RelatingStructure?.value;
          const sObj = storeyMetaMap.get(structId);
          if (!sObj || !Array.isArray(rel?.RelatedElements)) continue;
          for (const ref of rel.RelatedElements) {
            if (ref && typeof ref.value === "number") {
              elemToStoreyCode.set(ref.value, sObj.code);
            }
          }
        }
      } catch {
        // 略過
      }

      // 繼承父元件樓層（例如帷幕板、樓梯梯段）
      try {
        const relAgg = ifcApi.GetLineIDsWithType(modelID, WebIFC.IFCRELAGGREGATES);
        for (let i = 0; i < relAgg.size(); i++) {
          const rel = ifcApi.GetLine(modelID, relAgg.get(i));
          const parentId = rel?.RelatingObject?.value;
          const parentCode = elemToStoreyCode.get(parentId) || storeyMetaMap.get(parentId)?.code;
          if (!parentCode || !Array.isArray(rel?.RelatedObjects)) continue;
          for (const ref of rel.RelatedObjects) {
            if (ref && typeof ref.value === "number" && !elemToStoreyCode.has(ref.value)) {
              elemToStoreyCode.set(ref.value, parentCode);
            }
          }
        }
      } catch {
        // 略過
      }

      // 3. 串流提取所有真實 3D 三角網格（暫存以便後續整體正規化置中與落地）
      const rawEntries = [];
      const countsByType = {};
      let totalTriangles = 0;
      const globalBox = new THREE.Box3();

      ifcApi.StreamAllMeshes(modelID, (flatMesh) => {
        const expressID = flatMesh.expressID;
        let typeName = "IFCELEMENT";
        try {
          const typeCode = ifcApi.GetLineType(modelID, expressID);
          typeName = (ifcApi.GetNameFromTypeCode(typeCode) || "IFCELEMENT").toUpperCase();
        } catch {
          // 預設型別
        }

        if (IGNORED_IFC_TYPES.has(typeName)) {
          if (typeof flatMesh.delete === "function") flatMesh.delete();
          return;
        }

        const placedGeoms = flatMesh.geometries;
        const size = placedGeoms.size();
        if (size === 0) {
          if (typeof flatMesh.delete === "function") flatMesh.delete();
          return;
        }

        const meshRecords = [];
        const elemBox = new THREE.Box3();
        let primaryColorHex = "#94a3b8";
        let primaryOpacity = 1;

        for (let i = 0; i < size; i++) {
          const placed = placedGeoms.get(i);
          const geom = ifcApi.GetGeometry(modelID, placed.geometryExpressID);
          const vSize = geom.GetVertexDataSize();
          const iSize = geom.GetIndexDataSize();

          if (vSize === 0 || iSize === 0) {
            if (typeof geom.delete === "function") geom.delete();
            continue;
          }

          const verts = ifcApi.GetVertexArray(geom.GetVertexData(), vSize);
          const indices = ifcApi.GetIndexArray(geom.GetIndexData(), iSize);
          const vCount = verts.length / 6;

          const posArr = new Float32Array(vCount * 3);
          const normArr = new Float32Array(vCount * 3);
          for (let v = 0; v < vCount; v++) {
            const base6 = v * 6;
            const base3 = v * 3;
            posArr[base3] = verts[base6];
            posArr[base3 + 1] = verts[base6 + 1];
            posArr[base3 + 2] = verts[base6 + 2];
            normArr[base3] = verts[base6 + 3];
            normArr[base3 + 1] = verts[base6 + 4];
            normArr[base3 + 2] = verts[base6 + 5];
          }

          const bufferGeom = new THREE.BufferGeometry();
          bufferGeom.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
          bufferGeom.setAttribute("normal", new THREE.BufferAttribute(normArr, 3));
          bufferGeom.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));

          const mat4 = new THREE.Matrix4().fromArray(placed.flatTransformation);
          bufferGeom.applyMatrix4(mat4);
          bufferGeom.computeBoundingBox();

          if (bufferGeom.boundingBox && !bufferGeom.boundingBox.isEmpty()) {
            elemBox.union(bufferGeom.boundingBox);
            globalBox.union(bufferGeom.boundingBox);
          }

          const col = placed.color || { x: 0.72, y: 0.76, z: 0.82, w: 1 };
          const r = Number.isFinite(col.x) ? col.x : 0.72;
          const g = Number.isFinite(col.y) ? col.y : 0.76;
          const b = Number.isFinite(col.z) ? col.z : 0.82;
          const a = Number.isFinite(col.w) ? col.w : 1;

          if (i === 0) {
            primaryColorHex = rgbToHex(r, g, b);
            primaryOpacity = a;
          }

          totalTriangles += Math.floor(indices.length / 3);
          meshRecords.push({
            geometry: bufferGeom,
            color: new THREE.Color(r, g, b),
            opacity: a
          });

          if (typeof geom.delete === "function") geom.delete();
        }

        if (typeof flatMesh.delete === "function") flatMesh.delete();
        if (!meshRecords.length || elemBox.isEmpty()) return;

        // 讀取構件名稱與屬性
        let elemName = `${typeName} #${expressID}`;
        let objType = typeName;
        let guid = "";
        try {
          const line = ifcApi.GetLine(modelID, expressID);
          const n = decodeIfcStepString(line?.Name?.value || "");
          if (n) elemName = n;
          const ot = decodeIfcStepString(line?.ObjectType?.value || "");
          if (ot) objType = `${typeName}: ${ot}`;
          if (line?.GlobalId?.value) guid = line.GlobalId.value;
        } catch {
          // 保留預設名稱
        }

        countsByType[typeName] = (countsByType[typeName] || 0) + 1;
        rawEntries.push({
          expressID,
          typeName,
          elemName,
          objType,
          guid,
          elemBox,
          primaryColorHex,
          primaryOpacity,
          meshRecords
        });
      });

      ifcApi.CloseModel(modelID);

      if (rawEntries.length === 0) {
        throw new Error("此 IFC 檔案未包含可渲染的 3D 幾何網格（可能僅有純文字屬性定義，無幾何實體）。");
      }

      // 4. 將整個建築置中於 X/Z 軸原點，且最低點對齊 Y = 0（保留真實相對樓層高程）
      const center = new THREE.Vector3();
      globalBox.getCenter(center);
      const offsetX = -center.x;
      const offsetY = -globalBox.min.y;
      const offsetZ = -center.z;

      // 同步調整樓層高程基準
      let normalizedLevels = levels;
      if (normalizedLevels.length > 0) {
        const baseLvlElev = normalizedLevels[0].elevation;
        normalizedLevels = normalizedLevels.map(lv => ({
          ...lv,
          elevation: Number((lv.elevation - baseLvlElev).toFixed(2))
        }));
      } else {
        const totalH = Math.max(3.6, globalBox.max.y - globalBox.min.y);
        const estFloors = Math.max(1, Math.min(8, Math.round(totalH / 3.6)));
        const stepH = Number((totalH / estFloors).toFixed(2));
        normalizedLevels = [];
        for (let i = 0; i < estFloors; i++) {
          normalizedLevels.push({
            code: `${i + 1}F`,
            name: `IFC 樓層 ${i + 1}F`,
            elevation: Number((i * stepH).toFixed(2)),
            height: stepH
          });
        }
      }

      // 輔助函式：依 Y 高程找最近樓層
      const inferLevelByY = (minY) => {
        let best = normalizedLevels[0].code;
        for (const lv of normalizedLevels) {
          if (minY >= lv.elevation - 0.5) best = lv.code;
        }
        return best;
      };

      // 5. 組裝真正要掛載至 Three.js Scene 的資料，回傳待使用者按「確認匯入」後掛載
      const elements = [];
      const preparedGroups = [];
      const finalBounds = new THREE.Box3();

      for (const item of rawEntries) {
        const { category, revitCategory } = mapIfcTypeToCategory(item.typeName);
        const id = `#IFC-${item.expressID}`;

        // 平移所有幾何至置中落地座標系
        const shiftedBox = new THREE.Box3();
        for (const mr of item.meshRecords) {
          mr.geometry.translate(offsetX, offsetY, offsetZ);
          mr.geometry.computeBoundingBox();
          if (mr.geometry.boundingBox) {
            shiftedBox.union(mr.geometry.boundingBox);
            finalBounds.union(mr.geometry.boundingBox);
          }
        }

        const sizeVec = new THREE.Vector3();
        shiftedBox.getSize(sizeVec);
        const minPt = shiftedBox.min;
        const boxArr = [
          Number(minPt.x.toFixed(3)),
          Number(minPt.y.toFixed(3)),
          Number(minPt.z.toFixed(3)),
          Number(Math.max(0.02, sizeVec.x).toFixed(3)),
          Number(Math.max(0.02, sizeVec.y).toFixed(3)),
          Number(Math.max(0.02, sizeVec.z).toFixed(3))
        ];

        const levelCode = elemToStoreyCode.get(item.expressID) || inferLevelByY(boxArr[1]);

        elements.push({
          id,
          expressID: item.expressID,
          name: item.elemName,
          category,
          revitCategory,
          family: item.objType,
          level: levelCode,
          box: boxArr,
          color: item.primaryColorHex,
          opacity: item.primaryOpacity,
          material: `IFC 真實材質 (${item.typeName})`,
          area: `${(boxArr[3] * boxArr[5]).toFixed(2)} m²`,
          volume: `${(boxArr[3] * boxArr[4] * boxArr[5]).toFixed(2)} m³`,
          phase: `IFC ${schema} (${fileName})`,
          _isWebIfc: true
        });

        preparedGroups.push({
          id,
          category,
          level: levelCode,
          origBox: [...boxArr],
          meshRecords: item.meshRecords
        });
      }

      const bSize = new THREE.Vector3();
      finalBounds.getSize(bSize);
      const bCenter = new THREE.Vector3();
      finalBounds.getCenter(bCenter);

      // 建立動態結構軸線涵蓋真實模型寬深
      const halfX = Math.max(6, bSize.x * 0.5);
      const halfZ = Math.max(6, bSize.z * 0.5);
      const gridAxes = {
        x: [-halfX, -halfX / 3, halfX / 3, halfX].map((p, i) => ({
          label: String.fromCharCode(65 + i),
          pos: Number((bCenter.x + p).toFixed(1))
        })),
        z: [-halfZ, 0, halfZ].map((p, i) => ({
          label: String(i + 1),
          pos: Number((bCenter.z + p).toFixed(1))
        }))
      };

      const project = {
        projectName: fileName,
        revitVersion: `OpenBIM ${schema} (Three.js + web-ifc)`,
        isWebIfcModel: true,
        levels: normalizedLevels,
        gridAxes,
        rooms: normalizedLevels.map((lv, i) => ({
          level: lv.code,
          name: lv.name,
          number: `${i + 1}01`,
          area: `${(bSize.x * bSize.z).toFixed(0)} m²`,
          x: Number(bCenter.x.toFixed(2)),
          z: Number(bCenter.z.toFixed(2))
        })),
        doors: [],
        waypoints: [
          {
            id: "wp-ifc-iso",
            name: "IFC 全棟 3D 等角總覽",
            level: "ALL",
            desc: `${normalizedLevels.length} 層・${elements.length} 真實構件 (${totalTriangles.toLocaleString()} 三角面)`,
            vr: { x: Number(bCenter.x.toFixed(2)), z: Number((finalBounds.max.z + 2.5).toFixed(2)), yaw: 0, pitch: 0 },
            cam3d: { yaw: 0.68, pitch: 0.44, dist: Math.max(12, Math.hypot(bSize.x, bSize.y, bSize.z) * 1.15) }
          },
          {
            id: "wp-ifc-entry",
            name: `${normalizedLevels[0].code} 第一人稱入口漫遊`,
            level: normalizedLevels[0].code,
            desc: `進入 ${fileName} 真實建築內部`,
            vr: {
              x: Number(bCenter.x.toFixed(2)),
              z: Number((finalBounds.max.z - Math.min(2.0, bSize.z * 0.15)).toFixed(2)),
              yaw: 0,
              pitch: -0.02
            },
            cam3d: { yaw: 0.52, pitch: 0.36, dist: Math.max(10, Math.hypot(bSize.x, bSize.z) * 0.9) }
          }
        ],
        issues: [],
        elements
      };

      return {
        schema,
        projectTitle: fileName,
        totalDetected: elements.length,
        totalTriangles,
        countsByType,
        bounds: {
          min: [finalBounds.min.x, finalBounds.min.y, finalBounds.min.z],
          max: [finalBounds.max.x, finalBounds.max.y, finalBounds.max.z],
          size: [bSize.x, bSize.y, bSize.z]
        },
        project,
        preparedGroups
      };
    } catch (err) {
      try { ifcApi.CloseModel(modelID); } catch {}
      throw err;
    }
  }

  // 正式將解析完成的 IFC 三角網格掛載到 Three.js 場景
  activatePreparedModel(prepared) {
    this.clearModel();
    const bounds = new THREE.Box3();

    for (const pg of prepared.preparedGroups) {
      const group = new THREE.Group();
      group.userData = { elementId: pg.id };
      const meshes = [];

      for (const mr of pg.meshRecords) {
        const isGlass = mr.opacity < 0.96 || pg.category === "Curtain";
        const mat = new THREE.MeshStandardMaterial({
          color: mr.color.clone(),
          roughness: isGlass ? 0.18 : 0.72,
          metalness: isGlass ? 0.15 : 0.06,
          transparent: mr.opacity < 0.99,
          opacity: mr.opacity,
          side: THREE.DoubleSide
        });
        const mesh = new THREE.Mesh(mr.geometry, mat);
        mesh.userData = {
          elementId: pg.id,
          origColor: mr.color.clone(),
          origOpacity: mr.opacity
        };
        group.add(mesh);
        meshes.push(mesh);
        this.allPickableMeshes.push(mesh);

        if (mr.geometry.boundingBox) bounds.union(mr.geometry.boundingBox);
      }

      this.modelRoot.add(group);
      this.elementGroups.set(pg.id, {
        group,
        meshes,
        origBox: pg.origBox,
        category: pg.category,
        level: pg.level
      });
    }

    // 調整網格尺寸以匹配真實建築大小
    const size = new THREE.Vector3();
    bounds.getSize(size);
    const gridSpan = Math.max(30, Math.ceil(Math.max(size.x, size.z) * 1.8 / 10) * 10);
    this.scene.remove(this.gridHelper);
    this.gridHelper = new THREE.GridHelper(gridSpan, Math.min(80, Math.round(gridSpan / 2)), 0x475569, 0x1e293b);
    this.gridHelper.position.y = -0.02;
    this.scene.add(this.gridHelper);

    this.modelBounds = bounds;
    this.lastSyncSig = "";
    this.active = true;
  }

  invalidateScene() {
    this.lastSyncSig = "";
  }

  // 同步所有 IFC 構件的可見度、顏色修改、位置/尺寸修改、選取高亮與渲染模式（含快取避免旋轉時重複遍歷）
  syncSceneWithState(state, { filterLevel, renderMode, clippingPlanes }) {
    const clipKey = clippingPlanes.map(p => p.constant.toFixed(2)).join(",");
    const catKey = Object.entries(state.visibleCategories).map(([k, v]) => `${k}:${v ? 1 : 0}`).join(",");
    const b4dKey = state.build4d && state.build4d.enabled ? `4d:${state.build4d.progress.toFixed(3)}` : "4d:off";
    const sig = `${filterLevel ? 1 : 0}|${state.activeLevel}|${renderMode}|${state.selectedId || ""}|${catKey}|${clipKey}|${b4dKey}|${state.sceneRevision || 0}`;
    if (sig === this.lastSyncSig) return;
    this.lastSyncSig = sig;

    const elMap = new Map((state.project.elements || []).map(e => [e.id, e]));
    const selectedId = state.selectedId;
    const levels = state.project.levels || [];
    const totalSlots = Math.max(1, levels.length) * 6 + 0.5;
    const catOrder = { Floor: 0, Column: 1, Wall: 2, Curtain: 3, MEP: 4, Furniture: 5 };
    const use4d = Boolean(state.build4d && state.build4d.enabled);
    const prog4d = use4d ? state.build4d.progress : 1;

    for (const [id, entry] of this.elementGroups.entries()) {
      const el = elMap.get(id);
      if (!el) {
        // 業主已移除此構件
        entry.group.visible = false;
        continue;
      }

      const catVisible = state.visibleCategories[el.category] !== false;
      const lvlVisible = !filterLevel || state.activeLevel === "ALL" || el.level === state.activeLevel;
      let buildVisible = true;
      if (use4d) {
        const lvlIdx = Math.max(0, levels.findIndex(l => l.code === el.level));
        const isRoof = (el.revitCategory || "").includes("Roof") || (el.name || "").includes("屋頂");
        const slot = isRoof ? (levels.length * 6) : (lvlIdx * 6 + (catOrder[el.category] ?? 3));
        buildVisible = (slot / totalSlots) <= prog4d;
      }
      entry.group.visible = catVisible && lvlVisible && buildVisible;
      if (!entry.group.visible) continue;

      // 同步業主修改的位置與尺寸縮放（以原 min 角點為基準）
      const ob = entry.origBox;
      const nb = el.box;
      const sx = ob[3] > 0.001 ? nb[3] / ob[3] : 1;
      const sy = ob[4] > 0.001 ? nb[4] / ob[4] : 1;
      const sz = ob[5] > 0.001 ? nb[5] / ob[5] : 1;

      entry.group.scale.set(sx, sy, sz);
      entry.group.position.set(
        nb[0] - ob[0] * sx,
        nb[1] - ob[1] * sy,
        nb[2] - ob[2] * sz
      );

      const isSelected = id === selectedId;
      const isModifiedColor = Boolean(el._colorModified);
      const isWire = renderMode === "wireframe";
      const isXray = renderMode === "xray";

      for (const m of entry.meshes) {
        const mat = m.material;
        mat.clippingPlanes = clippingPlanes;
        mat.wireframe = isWire;

        if (isSelected) {
          mat.color.set("#3b82f6");
          mat.emissive.set("#1d4ed8");
          mat.emissiveIntensity = 0.35;
          mat.transparent = false;
          mat.opacity = 1;
        } else {
          mat.emissive.set("#000000");
          mat.emissiveIntensity = 0;
          if (isModifiedColor && el.color) {
            mat.color.set(el.color);
          } else {
            mat.color.copy(m.userData.origColor);
          }

          const baseOp = m.userData.origOpacity;
          if (isXray) {
            mat.transparent = true;
            mat.opacity = Math.min(baseOp, 0.25);
          } else {
            mat.transparent = baseOp < 0.99;
            mat.opacity = baseOp;
          }
        }
        mat.needsUpdate = false;
      }
    }
  }

  ensureRendererSize(w, h) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    return { w, h, dpr };
  }

  resizeTargetCanvas(canvas) {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(100, Math.floor(rect.width));
    const h = Math.max(100, Math.floor(rect.height));
    const pw = Math.floor(w * dpr);
    const ph = Math.floor(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    return { w, h, dpr, pw, ph };
  }

  // 1. 渲染 3D BIM 視圖（WebGL -> canvas3d）
  render3D(canvas3d, state) {
    const { w, h, dpr, pw, ph } = this.resizeTargetCanvas(canvas3d);
    this.ensureRendererSize(w, h);

    const { cam3d, vr, project, renderMode, sectionCutY, activeLevel } = state;
    const eye = new THREE.Vector3(
      cam3d.target[0] + cam3d.dist * Math.cos(cam3d.pitch) * Math.sin(cam3d.yaw),
      cam3d.target[1] + cam3d.dist * Math.sin(cam3d.pitch),
      cam3d.target[2] + cam3d.dist * Math.cos(cam3d.pitch) * Math.cos(cam3d.yaw)
    );
    const target = new THREE.Vector3(cam3d.target[0], cam3d.target[1], cam3d.target[2]);

    this.cam3d.aspect = w / h;
    this.cam3d.position.copy(eye);
    this.cam3d.lookAt(target);
    this.cam3d.updateProjectionMatrix();

    this.clipTopPlane.constant = sectionCutY;
    const maxCut = parseFloat(document.getElementById("sectionCutSlider")?.max || "999");
    const clips = sectionCutY < maxCut - 0.15 ? [this.clipTopPlane] : [];

    this.scene.background = new THREE.Color(0x131c2e);
    this.gridHelper.visible = true;
    this.syncSceneWithState(state, { filterLevel: true, renderMode, clippingPlanes: clips });

    this.renderer.setViewport(0, 0, w, h);
    this.renderer.setScissorTest(false);
    this.renderer.render(this.scene, this.cam3d);

    const ctx = canvas3d.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);
    ctx.drawImage(this.glCanvas, 0, 0, pw, ph);

    // 疊加 3D VR 視點與審查標註點
    ctx.save();
    ctx.scale(dpr, dpr);
    const projectToScreen = (x, y, z) => {
      const v = new THREE.Vector3(x, y, z).project(this.cam3d);
      if (v.z > 1 || v.z < -1) return null;
      return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * h];
    };

    const lvObj = project.levels.find(l => l.code === vr.level) || project.levels[0];
    const baseY = lvObj ? lvObj.elevation : 0;
    const sHead = projectToScreen(vr.x, baseY + vr.eyeHeight, vr.z);
    const sBase = projectToScreen(vr.x, baseY, vr.z);
    if (sHead && sBase) {
      ctx.strokeStyle = "#10b981";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(sBase[0], sBase[1]);
      ctx.lineTo(sHead[0], sHead[1]);
      ctx.stroke();

      ctx.fillStyle = "#10b981";
      ctx.beginPath();
      ctx.arc(sHead[0], sHead[1], 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = "600 11px sans-serif";
      ctx.fillStyle = "#6ee7b7";
      ctx.fillText("VR Cam", sHead[0] + 8, sHead[1] - 6);
    }

    for (const iss of project.issues || []) {
      if (activeLevel !== "ALL" && iss.level !== activeLevel) continue;
      const lv = project.levels.find(l => l.code === iss.level);
      const sp = projectToScreen(iss.x, (lv ? lv.elevation : 0) + 2.0, iss.z);
      if (!sp) continue;
      ctx.fillStyle = iss.severity === "high" ? "#ef4444" : iss.severity === "medium" ? "#f59e0b" : "#38bdf8";
      ctx.beginPath();
      ctx.arc(sp[0], sp[1], 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    ctx.restore();

    let visibleCount = 0;
    for (const entry of this.elementGroups.values()) {
      if (entry.group.visible) visibleCount++;
    }
    return visibleCount;
  }

  // 2. 渲染 2D 真實建築水平剖切平面圖（WebGL Orthographic -> canvas2d 底圖）
  render2DUnderlay(canvas2d, state, planLevel) {
    const { w, h, pw, ph } = this.resizeTargetCanvas(canvas2d);
    this.ensureRendererSize(w, h);

    const { cam2d, project } = state;
    const lvObj = project.levels.find(l => l.code === planLevel) || project.levels[0];
    const elev = lvObj ? lvObj.elevation : 0;

    // 精準與 engine2d.js 的 worldToScreen 像素對齊
    const halfW = w / (2 * cam2d.scale);
    const halfH = h / (2 * cam2d.scale);
    this.cam2d.left = -halfW;
    this.cam2d.right = halfW;
    this.cam2d.top = halfH;
    this.cam2d.bottom = -halfH;
    this.cam2d.near = 0.1;
    this.cam2d.far = 600;
    this.cam2d.up.set(0, 0, -1); // -Z 朝螢幕上方（北向）
    const topY = (this.modelBounds ? this.modelBounds.max.y : 30) + 80;
    this.cam2d.position.set(cam2d.x, topY, cam2d.z);
    this.cam2d.lookAt(cam2d.x, elev, cam2d.z);
    this.cam2d.updateProjectionMatrix();

    // 建築標準平面圖剖切面：該樓層地坪 -0.35m 至 +1.35m
    this.clipTopPlane.constant = elev + 1.35;
    this.clipBottomPlane.constant = -(elev - 0.35);

    this.scene.background = new THREE.Color(0xf8fafc);
    this.gridHelper.visible = false;
    this.syncSceneWithState(state, {
      filterLevel: false,
      renderMode: "shaded",
      clippingPlanes: [this.clipTopPlane, this.clipBottomPlane]
    });

    this.renderer.setViewport(0, 0, w, h);
    this.renderer.setScissorTest(false);
    this.renderer.render(this.scene, this.cam2d);

    const ctx = canvas2d.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.glCanvas, 0, 0, pw, ph);
  }

  // 3. 渲染 VR 第一人稱 / 雙眼立體（WebGL -> canvasVr）
  renderVR(canvasVr, state) {
    const { w, h, dpr, pw, ph } = this.resizeTargetCanvas(canvasVr);
    this.ensureRendererSize(w, h);

    const { vr, vrMode, project } = state;
    const lvObj = project.levels.find(l => l.code === vr.level) || project.levels[0];
    const baseElev = lvObj ? lvObj.elevation : 0;
    const eyeY = baseElev + vr.eyeHeight;

    this.scene.background = new THREE.Color(0x1e3a5f);
    this.gridHelper.visible = true;
    this.syncSceneWithState(state, { filterLevel: false, renderMode: "shaded", clippingPlanes: [] });

    const renderEye = (vx, vy, vw, vh, eyeOffset) => {
      const rightX = Math.cos(vr.yaw);
      const rightZ = Math.sin(vr.yaw);
      const ex = vr.x + rightX * eyeOffset;
      const ez = vr.z + rightZ * eyeOffset;
      const tx = ex + Math.sin(vr.yaw) * Math.cos(vr.pitch);
      const ty = eyeY + Math.sin(vr.pitch);
      const tz = ez - Math.cos(vr.yaw) * Math.cos(vr.pitch);

      this.camVr.aspect = Math.max(0.1, vw / Math.max(1, vh));
      this.camVr.position.set(ex, eyeY, ez);
      this.camVr.lookAt(tx, ty, tz);
      this.camVr.updateProjectionMatrix();

      this.renderer.setViewport(vx, vy, vw, vh);
      this.renderer.setScissor(vx, vy, vw, vh);
      this.renderer.setScissorTest(true);
      this.renderer.render(this.scene, this.camVr);
    };

    if (vrMode === "stereo") {
      const halfW = Math.floor(w * 0.5);
      renderEye(0, 0, halfW, h, -0.032);
      renderEye(halfW, 0, w - halfW, h, 0.032);
    } else {
      renderEye(0, 0, w, h, 0);
    }
    this.renderer.setScissorTest(false);

    const ctx = canvasVr.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pw, ph);
    ctx.drawImage(this.glCanvas, 0, 0, pw, ph);

    // 疊加 VR 準星與分屏標示
    ctx.save();
    ctx.scale(dpr, dpr);
    const drawReticle = (cx, cy) => {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
      ctx.stroke();
    };
    if (vrMode === "stereo") {
      const halfW = w * 0.5;
      ctx.fillStyle = "#020617";
      ctx.fillRect(halfW - 2, 0, 4, h);
      ctx.font = "600 10.5px sans-serif";
      ctx.fillStyle = "rgba(226, 232, 240, 0.8)";
      ctx.fillText("L-EYE (Three.js SBS)", 12, 20);
      ctx.fillText("R-EYE (Three.js SBS)", halfW + 14, 20);
      drawReticle(halfW * 0.5, h * 0.5);
      drawReticle(halfW * 1.5, h * 0.5);
    } else {
      drawReticle(w * 0.5, h * 0.5);
    }
    ctx.restore();
  }

  // 4. 3D 畫面滑鼠點擊 Raycasting 精準選取 IFC 構件
  pickElement3D(px, py, canvas3d, state) {
    if (!this.active) return null;
    const rect = canvas3d.getBoundingClientRect();
    const ndcX = (px / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = -(py / Math.max(1, rect.height)) * 2 + 1;

    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.cam3d);
    const visibleMeshes = this.allPickableMeshes.filter(m => m.parent && m.parent.visible);
    const hits = this.raycaster.intersectObjects(visibleMeshes, false);

    const maxCut = parseFloat(document.getElementById("sectionCutSlider")?.max || "999");
    const hasCut = state.sectionCutY < maxCut - 0.15;

    for (const hit of hits) {
      if (hasCut && hit.point.y > state.sectionCutY + 0.02) continue;
      const elId = hit.object.userData?.elementId;
      const found = state.project.elements.find(e => e.id === elId);
      if (found) return found;
    }
    return null;
  }

  // 5. 2D 平面圖點擊 Raycasting 選取 IFC 構件
  pickElement2D(px, py, canvas2d, state, planLevel) {
    if (!this.active) return null;
    const rect = canvas2d.getBoundingClientRect();
    const ndcX = (px / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = -(py / Math.max(1, rect.height)) * 2 + 1;

    const lvObj = state.project.levels.find(l => l.code === planLevel) || state.project.levels[0];
    const elev = lvObj ? lvObj.elevation : 0;

    this.raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), this.cam2d);
    const visibleMeshes = this.allPickableMeshes.filter(m => m.parent && m.parent.visible);
    const hits = this.raycaster.intersectObjects(visibleMeshes, false);

    for (const hit of hits) {
      if (hit.point.y > elev + 1.38 || hit.point.y < elev - 0.38) continue;
      const elId = hit.object.userData?.elementId;
      const found = state.project.elements.find(e => e.id === elId);
      // 優先選取非樓板構件（與 engine2d 體驗一致）
      if (found && found.category !== "Floor") return found;
    }
    return null;
  }
}

window.IfcWebEngine = new IfcWebEngine();
window.dispatchEvent(new CustomEvent("ifc-engine-ready"));
