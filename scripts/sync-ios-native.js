// 在 `cap sync ios` 之后对齐 iOS Xcode 工程的自定义插件文件与版本号，
// 防止 Capacitor CLI 重新生成配置时遗留旧版本号或未登记原生桥接源码。
const fs = require('node:fs');
const path = require('node:path');
const { version } = require('../package.json');

const ROOT = path.resolve(__dirname, '..');
const PBXPROJ = path.join(ROOT, 'ios', 'App', 'App.xcodeproj', 'project.pbxproj');
const NATIVE_FILES = ['MainViewController.swift', 'SyncCredentialsPlugin.swift', 'HapticsPlugin.swift'];

// 固定 UUID（24 位十六进制），确保多次执行幂等。
const IDS = {
  MainViewController: {
    fileRef: 'A1B2C3D40100000000000001',
    buildFile: 'A1B2C3D40200000000000001'
  },
  SyncCredentialsPlugin: {
    fileRef: 'A1B2C3D40100000000000002',
    buildFile: 'A1B2C3D40200000000000002'
  },
  HapticsPlugin: {
    fileRef: 'A1B2C3D40100000000000003',
    buildFile: 'A1B2C3D40200000000000003'
  }
};

function syncIosNativeProject() {
  if (!fs.existsSync(PBXPROJ)) throw new Error(`未找到 iOS 工程文件：${PBXPROJ}`);
  for (const file of NATIVE_FILES) {
    const filePath = path.join(ROOT, 'ios', 'App', 'App', file);
    if (!fs.existsSync(filePath)) throw new Error(`缺少 iOS 原生源码：${filePath}`);
  }

  let pbx = fs.readFileSync(PBXPROJ, 'utf8');
  const [major = 0, minor = 0, patch = 0] = version.split('-')[0].split('.').map(Number);
  const code = String(major * 10000 + minor * 100 + patch);

  // 对齐版本号
  pbx = pbx.replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${version};`);
  pbx = pbx.replace(/CURRENT_PROJECT_VERSION = [^;]+;/g, `CURRENT_PROJECT_VERSION = ${code};`);

  // 若关键条目缺失（例如被外部工具重写），自动补齐 pbxproj 四个必需区块
  for (const file of NATIVE_FILES) {
    const key = file.replace(/\.swift$/, '');
    const ids = IDS[key];
    if (!ids) throw new Error(`未配置固定 UUID：${file}`);
    if (!pbx.includes(`${ids.fileRef} /* ${file} */ = {isa = PBXFileReference;`)) {
      pbx = pbx.replace(
        '/* End PBXFileReference section */',
        `\t\t${ids.fileRef} /* ${file} */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = ${file}; sourceTree = "<group>"; };\n/* End PBXFileReference section */`
      );
    }
    if (!pbx.includes(`${ids.buildFile} /* ${file} in Sources */ = {isa = PBXBuildFile;`)) {
      pbx = pbx.replace(
        '/* End PBXBuildFile section */',
        `\t\t${ids.buildFile} /* ${file} in Sources */ = {isa = PBXBuildFile; fileRef = ${ids.fileRef} /* ${file} */; };\n/* End PBXBuildFile section */`
      );
    }
    if (!new RegExp(`${ids.fileRef} /\\* ${file} \\*/,`).test(pbx)) {
      pbx = pbx.replace(
        /(\t\t\t\t504EC3071FED79650016851F \/\* AppDelegate\.swift \*\/,\n)/,
        `$1\t\t\t\t${ids.fileRef} /* ${file} */,\n`
      );
    }
    if (!new RegExp(`${ids.buildFile} /\\* ${file} in Sources \\*/,`).test(pbx)) {
      pbx = pbx.replace(
        /(\t\t\t\t504EC3081FED79650016851F \/\* AppDelegate\.swift in Sources \*\/,\n)/,
        `$1\t\t\t\t${ids.buildFile} /* ${file} in Sources */,\n`
      );
    }
  }

  fs.writeFileSync(PBXPROJ, pbx, 'utf8');
  console.log(`iOS Xcode 工程同步完成：版本 ${version} (${code})，已注册 ${NATIVE_FILES.join(', ')}`);
}

if (require.main === module) syncIosNativeProject();
module.exports = { syncIosNativeProject };
