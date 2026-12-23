# RevitSync Hub — BIM 3D・2D 平面圖・VR 整合檢視平台

線上預覽網址（GitHub Pages）：https://dadajin666.github.io/revit-bim-vr-hub/

## 專案簡介

**RevitSync Hub** 是一個零外部相依、純前端（HTML / CSS / JavaScript）打造的 BIM 建築資訊模型整合檢視平台，支援以下核心功能：

- **三視圖即時聯動**：同時顯示 3D BIM 模型、2D 建築平面圖與 VR 第一人稱沉浸漫遊視角，支援多種版面切換。
- **樓層與 Revit 構件圖層管理**：支援全棟與 1F～3F 樓層切換，以及結構牆、柱樑、帷幕牆、樓板、機電管線（MEP）、家具等圖層開關。
- **3D 視覺化與剖面裁切**：支援實體著色、X 光透視、線框模式、垂直剖面高度裁切與快速視角切換。
- **2D 平面圖互動工具**：支援點擊平面圖即時傳送 VR 視角、兩點距離量測、結構軸線顯示。
- **VR 沉浸漫遊與審查標註**：支援單眼預覽與雙眼立體（SBS）分屏、視點高度切換、設計審查標註建立與報告匯出。
- **Revit / IFC / JSON 檔案識別與 1:1 真實幾何匯入**：支援拖放或選取 `.ifc`（透過 **Three.js + web-ifc WebAssembly** 1:1 還原 Revit 匯出的真實 3D 三角網格、斜牆、門窗開洞、樓梯、2D 正交水平剖切平面圖與 VR 漫遊）、`.rvt`/`.rfa`/`.rte`（驗證 OLE2 標頭、擷取 `BasicFileInfo` 與內嵌 `RevitPreview4.0` 縮圖）及 `.json`（外掛幾何與版本差異比對）。
- **業主變更紀錄與差異追蹤**：支援設定操作者身分（業主／建築師／顧問）、直接在構件屬性面板修改材質、顏色、位置與尺寸、標記移除或手動新增空間需求，自動記錄每一筆 **Before → After** 前後差異，並支援一鍵定位、一鍵還原、本機自動存檔與匯出 CSV（Excel）／JSON 明細報告。
- **Revit 外掛串接介面**：內建 WebSocket 橋接設定、模擬資料推送與模型 JSON 匯入功能。

## 檔案結構

- `index.html`：主頁面、多視圖工作區、Revit 匯入中心與業主變更紀錄介面
- `styles.css`：整體介面樣式與響應式佈局
- `data.js`：範例建築模型資料、樓層設定與預設審查標註
- `revitParser.js`：Revit（OLE2 / `BasicFileInfo`）、IFC 與 JSON 檔案識別解析器
- `engine3d.js`：純前端 3D BIM 與 VR 渲染引擎
- `engine2d.js`：2D 建築平面圖渲染與量測引擎
- `app.js`：三視圖聯動控制、構件編輯器、業主變更追蹤與 Revit 橋接邏輯
