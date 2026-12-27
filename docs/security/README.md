# 安全相關的產出

| 檔案 | 內容 | 怎麼產生 |
| --- | --- | --- |
| [sbom.cdx.json](sbom.cdx.json) | 軟體物料清單（CycloneDX 1.5），含模型與 WASM 的 SHA-256 | `npm run sbom` |
| [THIRD_PARTY.md](THIRD_PARTY.md) | 第三方軟體、模型與授權 | `npm run sbom` |
| [../NETWORK.md](../NETWORK.md) | 每個操作流程實際連到哪裡 | `node e2e/network.mjs <網址> docs/NETWORK.md` |
| [security.yml](../../.github/workflows/security.yml) | GitHub Actions 的持續整合檢查：安裝、`npm audit`、套件簽章、模型 SHA-256、型別、單元測試、建置、秘密掃描、瀏覽器測試（Ubuntu 的 Chrome 與 WebKit；macOS 的 WebKit 加 4 支公開影片當假鏡頭） | 手動維護；每次推送到 main、每個合併請求、每週一自動執行 |
