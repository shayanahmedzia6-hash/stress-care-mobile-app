/**
 * Convert sketch StressCare_RF_Model.h → assets/ml/rf_model.json
 * Compact arrays for Metro / phone RF inference.
 */
const fs = require('fs');
const path = require('path');

const headerPath = path.resolve(
  __dirname,
  '..',
  '..',
  'sketch_jan9a',
  'StressCare_RF_Model.h'
);
const altHeader = path.resolve(__dirname, '..', 'sketch_jan9a', 'StressCare_RF_Model.h');
const src = fs.existsSync(headerPath) ? headerPath : altHeader;
const outPath = path.resolve(__dirname, '..', 'assets', 'ml', 'rf_model.json');

const text = fs.readFileSync(src, 'utf8');

const treeMatch = text.match(/TREE_COUNT\s*=\s*(\d+)/);
const nodeMatch = text.match(/NODE_COUNT\s*=\s*(\d+)/);
if (!treeMatch || !nodeMatch) {
  console.error('Could not parse TREE_COUNT / NODE_COUNT');
  process.exit(1);
}
const treeCount = Number(treeMatch[1]);
const nodeCount = Number(nodeMatch[1]);

const offBlock = text.match(/treeOffsets\[\][^=]*=\s*\{([\s\S]*?)\};/);
const nodeBlock = text.match(/treeNodes\[\][^=]*=\s*\{([\s\S]*?)\};/);
if (!offBlock || !nodeBlock) {
  console.error('Could not find treeOffsets / treeNodes arrays');
  process.exit(1);
}

let offsets = offBlock[1]
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .map((s) => Number(s.replace(/[ulUL]/g, '')));
// Header often appends NODE_COUNT as a sentinel after the last tree start.
if (offsets.length === treeCount + 1) {
  offsets = offsets.slice(0, treeCount);
}

const nodeRe = /\{\s*([-\d.eE+]+)f?\s*,\s*([-\d.eE+]+)f?\s*,\s*(\d+)\s*,\s*(-?\d+)\s*,\s*\d+\s*\}/g;
const thresholds = [];
const stressProbs = [];
const rights = [];
const features = [];
let m;
while ((m = nodeRe.exec(nodeBlock[1])) !== null) {
  thresholds.push(Number(m[1]));
  stressProbs.push(Number(m[2]));
  rights.push(Number(m[3]));
  features.push(Number(m[4]));
}

if (offsets.length !== treeCount) {
  console.error(`offsets ${offsets.length} != TREE_COUNT ${treeCount}`);
  process.exit(1);
}
if (thresholds.length !== nodeCount) {
  console.error(`nodes ${thresholds.length} != NODE_COUNT ${nodeCount}`);
  process.exit(1);
}

const payload = {
  format: 'stresscare-rf11',
  modelVersion: 'esp32-rf-phone',
  treeCount,
  nodeCount,
  featureOrder: [
    'EDA_Mean',
    'EDA_Std',
    'TEMP_Mean',
    'TEMP_Std',
    'ACC_Mean',
    'ACC_Std',
    'ACC_Magnitude_Mean',
    'ACC_Magnitude_Std',
    'HR_Est_BPM',
    'HRV_RMSSD',
    'HRV_SDNN',
  ],
  threshold: 0.5,
  offsets,
  t: thresholds,
  p: stressProbs,
  r: rights,
  f: features,
};

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(payload));
const mb = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2);
console.log(`Wrote ${outPath} (${mb} MB) trees=${treeCount} nodes=${nodeCount}`);
