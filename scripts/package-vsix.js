"use strict";

/**
 * Zero-dependency VSIX packager (pure Node.js built-ins: fs, path, zlib).
 * Produces a lean, standards-compliant .vsix archive ready for VS Code Marketplace
 * and Open VSX Registry (Cursor / Antigravity / Windsurf / VSCodium).
 */

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ROOT_DIR = path.resolve(__dirname, "..");

const EXCLUDE_DIRS = new Set([".git", ".github", ".vscode", "node_modules", "test", "scripts", "demo"]);
const EXCLUDE_REL_PATHS = new Set([
    "media/demo.gif",
    "media/social-preview.png"
]);
const EXCLUDE_REL_PREFIXES = ["media/screenshots/"];
const EXCLUDE_EXTS = new Set([".vsix", ".map"]);

function xmlEscape(str) {
    return String(str || "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

function resolveNls(text, nlsMap) {
    if (typeof text !== "string") return "";
    return text.replace(/%([^%]+)%/g, (m, key) => (nlsMap[key] !== undefined ? nlsMap[key] : m));
}

function buildVsixManifest(pkg, nlsMap) {
    const id = xmlEscape(pkg.name);
    const version = xmlEscape(pkg.version);
    const publisher = xmlEscape(pkg.publisher);
    const displayName = xmlEscape(resolveNls(pkg.displayName || pkg.name, nlsMap));
    const description = xmlEscape(resolveNls(pkg.description || "", nlsMap));
    const engine = xmlEscape((pkg.engines && pkg.engines.vscode) || "^1.70.0");
    const categories = xmlEscape((Array.isArray(pkg.categories) && pkg.categories.length ? pkg.categories : ["Other"]).join(","));
    const tags = xmlEscape((Array.isArray(pkg.keywords) ? pkg.keywords : ["pdf", "review", "translator"]).join(","));
    const extKind = xmlEscape((Array.isArray(pkg.extensionKind) ? pkg.extensionKind : ["ui", "workspace"]).join(","));
    const bannerColor = xmlEscape((pkg.galleryBanner && pkg.galleryBanner.color) || "#0b1324");
    const bannerTheme = xmlEscape((pkg.galleryBanner && pkg.galleryBanner.theme) || "dark");
    const repoUrl = xmlEscape((pkg.repository && pkg.repository.url) || "");
    const homepage = xmlEscape(pkg.homepage || "");
    const bugsUrl = xmlEscape((pkg.bugs && pkg.bugs.url) || "");
    const iconLine = pkg.icon ? `\n    <Icon>extension/${xmlEscape(pkg.icon)}</Icon>` : "";
    const iconAsset = pkg.icon ? `\n    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/${xmlEscape(pkg.icon)}" Addressable="true" />` : "";

    return `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011" xmlns:d="http://schemas.microsoft.com/developer/vsx-schema-design/2011">
  <Metadata>
    <Identity Language="en-US" Id="${id}" Version="${version}" Publisher="${publisher}" />
    <DisplayName>${displayName}</DisplayName>
    <Description xml:space="preserve">${description}</Description>
    <Tags>${tags}</Tags>
    <Categories>${categories}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${engine}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="${extKind}" />
      <Property Id="Microsoft.VisualStudio.Services.Branding.Color" Value="${bannerColor}" />
      <Property Id="Microsoft.VisualStudio.Services.Branding.Theme" Value="${bannerTheme}" />
      <Property Id="Microsoft.VisualStudio.Services.Links.Source" Value="${repoUrl}" />
      <Property Id="Microsoft.VisualStudio.Services.Links.Getstarted" Value="${homepage}" />
      <Property Id="Microsoft.VisualStudio.Services.Links.Support" Value="${bugsUrl}" />
      <Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true" />
    </Properties>${iconLine}
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Changelog" Path="extension/CHANGELOG.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE" Addressable="true" />${iconAsset}
  </Assets>
</PackageManifest>`;
}

function buildContentTypesXml(entries) {
    const mimeByExt = {
        json: "application/json",
        js: "application/javascript",
        css: "text/css",
        html: "text/html",
        md: "text/markdown",
        png: "image/png",
        svg: "image/svg+xml",
        gif: "image/gif",
        cur: "application/octet-stream",
        bcmap: "application/octet-stream",
        pfb: "application/octet-stream",
        ttf: "application/octet-stream",
        properties: "text/plain",
        txt: "text/plain",
        vsixmanifest: "text/xml"
    };

    const usedExts = new Set(["vsixmanifest", "json", "js", "css", "html", "md", "png", "txt"]);
    for (const e of entries) {
        const ext = path.extname(e.zipPath).slice(1).toLowerCase();
        if (ext) usedExts.add(ext);
    }

    const lines = [
        `<?xml version="1.0" encoding="utf-8"?>`,
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
    ];
    for (const ext of Array.from(usedExts).sort()) {
        const mime = mimeByExt[ext] || "application/octet-stream";
        lines.push(`  <Default Extension="${xmlEscape(ext)}" ContentType="${mime}"/>`);
    }
    lines.push(`</Types>`);
    return lines.join("\n");
}

function collectFiles(dir, relPrefix = "") {
    const out = [];
    const items = fs.readdirSync(dir, { withFileTypes: true });
    for (const item of items) {
        const full = path.join(dir, item.name);
        const rel = relPrefix ? `${relPrefix}/${item.name}` : item.name;
        if (item.isDirectory()) {
            if (EXCLUDE_DIRS.has(item.name)) continue;
            if (EXCLUDE_REL_PREFIXES.some((p) => (rel + "/").startsWith(p))) continue;
            out.push(...collectFiles(full, rel));
        } else if (item.isFile()) {
            const ext = path.extname(item.name).toLowerCase();
            if (EXCLUDE_EXTS.has(ext)) continue;
            if (EXCLUDE_REL_PATHS.has(rel)) continue;
            if (EXCLUDE_REL_PREFIXES.some((p) => rel.startsWith(p))) continue;
            out.push({
                zipPath: `extension/${rel}`,
                data: fs.readFileSync(full),
                mtime: fs.statSync(full).mtime
            });
        }
    }
    return out;
}

const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) {
            c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
        }
        t[i] = c >>> 0;
    }
    return t;
})();

function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) {
        c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
}

function dosDateTime(date) {
    const d = date instanceof Date ? date : new Date();
    const year = Math.max(1980, d.getFullYear());
    const dosTime = ((d.getHours() & 0x1F) << 11) | ((d.getMinutes() & 0x3F) << 5) | ((d.getSeconds() >> 1) & 0x1F);
    const dosDate = (((year - 1980) & 0x7F) << 9) | (((d.getMonth() + 1) & 0x0F) << 5) | (d.getDate() & 0x1F);
    return { dosTime, dosDate };
}

function createZipBuffer(entries) {
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
        const nameBuf = Buffer.from(entry.zipPath.replace(/\\/g, "/"), "utf8");
        const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, "utf8");
        const compressed = zlib.deflateRawSync(rawBuf, { level: 9 });
        const useDeflate = compressed.length < rawBuf.length;
        const payload = useDeflate ? compressed : rawBuf;
        const method = useDeflate ? 8 : 0;
        const crc = crc32(rawBuf);
        const { dosTime, dosDate } = dosDateTime(entry.mtime);

        const lh = Buffer.alloc(30);
        lh.writeUInt32LE(0x04034B50, 0);
        lh.writeUInt16LE(20, 4);
        lh.writeUInt16LE(0x0800, 6);
        lh.writeUInt16LE(method, 8);
        lh.writeUInt16LE(dosTime, 10);
        lh.writeUInt16LE(dosDate, 12);
        lh.writeUInt32LE(crc, 14);
        lh.writeUInt32LE(payload.length, 18);
        lh.writeUInt32LE(rawBuf.length, 22);
        lh.writeUInt16LE(nameBuf.length, 26);
        lh.writeUInt16LE(0, 28);
        localParts.push(lh, nameBuf, payload);

        const ch = Buffer.alloc(46);
        ch.writeUInt32LE(0x02014B50, 0);
        ch.writeUInt16LE(20, 4);
        ch.writeUInt16LE(20, 6);
        ch.writeUInt16LE(0x0800, 8);
        ch.writeUInt16LE(method, 10);
        ch.writeUInt16LE(dosTime, 12);
        ch.writeUInt16LE(dosDate, 14);
        ch.writeUInt32LE(crc, 16);
        ch.writeUInt32LE(payload.length, 20);
        ch.writeUInt32LE(rawBuf.length, 24);
        ch.writeUInt16LE(nameBuf.length, 28);
        ch.writeUInt16LE(0, 30);
        ch.writeUInt16LE(0, 32);
        ch.writeUInt16LE(0, 34);
        ch.writeUInt16LE(0, 36);
        ch.writeUInt32LE(0, 38);
        ch.writeUInt32LE(offset, 42);
        centralParts.push(ch, nameBuf);
        offset += lh.length + nameBuf.length + payload.length;
    }

    const centralBuf = Buffer.concat(centralParts);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054B50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(centralBuf.length, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);

    return Buffer.concat([...localParts, centralBuf, eocd]);
}

function main() {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8"));
    const nlsMap = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "package.nls.json"), "utf8"));
    const extEntries = collectFiles(ROOT_DIR);

    const manifestEntry = {
        zipPath: "extension.vsixmanifest",
        data: Buffer.from(buildVsixManifest(pkg, nlsMap), "utf8"),
        mtime: new Date()
    };
    const contentTypesEntry = {
        zipPath: "[Content_Types].xml",
        data: Buffer.from(buildContentTypesXml(extEntries), "utf8"),
        mtime: new Date()
    };

    const allEntries = [contentTypesEntry, manifestEntry, ...extEntries];
    const zipBuf = createZipBuffer(allEntries);
    const outName = `${pkg.name}-${pkg.version}.vsix`;
    const outPath = path.join(ROOT_DIR, outName);
    fs.writeFileSync(outPath, zipBuf);

    console.log(`Packaged ${outPath} (${allEntries.length} files, ${(zipBuf.length / 1024 / 1024).toFixed(2)} MB)`);
}

main();
