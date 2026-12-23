// =======================================
// ALANZ CREATION - PURE JS QR CODE GENERATOR
// Standard ISO/IEC 18004 Model 2 QR Codes (Versions 1-12, ECC L)
// Works 100% offline without external API dependency
// =======================================

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(function initGaloisTables() {
    let val = 1;
    for (let i = 0; i < 255; i++) {
        GF_EXP[i] = val;
        GF_LOG[val] = i;
        val <<= 1;
        if (val & 0x100) val ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) {
        GF_EXP[i] = GF_EXP[i - 255];
    }
})();

function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function getRSGeneratorPoly(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
        const next = new Array(poly.length + 1).fill(0);
        const factor = GF_EXP[i];
        for (let j = 0; j < poly.length; j++) {
            next[j] ^= poly[j];
            next[j + 1] ^= gfMul(poly[j], factor);
        }
        poly = next;
    }
    return poly;
}

function computeRSRemainder(data, ecCount) {
    const gen = getRSGeneratorPoly(ecCount);
    const res = new Uint8Array(data.length + ecCount);
    res.set(data, 0);

    for (let i = 0; i < data.length; i++) {
        const coef = res[i];
        if (coef !== 0) {
            for (let j = 0; j < gen.length; j++) {
                res[i + j] ^= gfMul(gen[j], coef);
            }
        }
    }
    return res.slice(data.length);
}

// Level L specs for versions 1..12: [totalDataCodewords, ecPerBlock, blocksGroup1Count, blocksGroup1Data, blocksGroup2Count, blocksGroup2Data]
const VERSION_SPECS = [
    null,
    [19, 7, 1, 19, 0, 0],     // V1 (21x21)
    [34, 10, 1, 34, 0, 0],    // V2 (25x25)
    [55, 15, 1, 55, 0, 0],    // V3 (29x29)
    [80, 20, 1, 80, 0, 0],    // V4 (33x33)
    [108, 26, 1, 108, 0, 0],  // V5 (37x37)
    [136, 18, 2, 68, 0, 0],   // V6 (41x41)
    [156, 20, 2, 78, 0, 0],   // V7 (45x45)
    [194, 24, 2, 97, 0, 0],   // V8 (49x49)
    [232, 30, 2, 116, 0, 0],  // V9 (53x53)
    [274, 18, 2, 68, 2, 69],  // V10 (57x57)
    [324, 20, 4, 81, 0, 0],   // V11 (61x61)
    [370, 24, 2, 92, 2, 93]   // V12 (65x65)
];

const ALIGNMENT_POSITIONS = [
    [],
    [],
    [6, 18],
    [6, 22],
    [6, 26],
    [6, 30],
    [6, 34],
    [6, 22, 38],
    [6, 24, 42],
    [6, 26, 46],
    [6, 28, 50],
    [6, 30, 54],
    [6, 32, 58]
];

function getVersionForByteLength(byteLen) {
    for (let v = 1; v < VERSION_SPECS.length; v++) {
        const countBits = v >= 10 ? 16 : 8;
        const headerBits = 4 + countBits;
        const totalBitsAvailable = VERSION_SPECS[v][0] * 8;
        if (headerBits + byteLen * 8 <= totalBitsAvailable) {
            return v;
        }
    }
    return -1;
}

function encodeDataBytes(utf8Bytes, version) {
    const [totalDataCodewords, ecPerBlock, g1Count, g1Data, g2Count, g2Data] =
        VERSION_SPECS[version];

    const bits = [];
    const pushBits = (val, len) => {
        for (let i = len - 1; i >= 0; i--) {
            bits.push((val >> i) & 1);
        }
    };

    // Byte mode indicator (0100)
    pushBits(0b0100, 4);

    // Character count indicator
    const countBits = version >= 10 ? 16 : 8;
    pushBits(utf8Bytes.length, countBits);

    for (const b of utf8Bytes) {
        pushBits(b, 8);
    }

    const capacityBits = totalDataCodewords * 8;
    const terminator = Math.min(4, capacityBits - bits.length);
    for (let i = 0; i < terminator; i++) bits.push(0);

    while (bits.length % 8 !== 0) bits.push(0);

    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
        let byte = 0;
        for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
        codewords.push(byte);
    }

    const padBytes = [0xec, 0x11];
    let padIdx = 0;
    while (codewords.length < totalDataCodewords) {
        codewords.push(padBytes[padIdx % 2]);
        padIdx++;
    }

    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;

    for (let i = 0; i < g1Count; i++) {
        const block = codewords.slice(offset, offset + g1Data);
        offset += g1Data;
        dataBlocks.push(block);
        ecBlocks.push(computeRSRemainder(block, ecPerBlock));
    }
    for (let i = 0; i < g2Count; i++) {
        const block = codewords.slice(offset, offset + g2Data);
        offset += g2Data;
        dataBlocks.push(block);
        ecBlocks.push(computeRSRemainder(block, ecPerBlock));
    }

    const interleaved = [];
    const maxDataLen = Math.max(g1Data, g2Data);
    for (let col = 0; col < maxDataLen; col++) {
        for (let b = 0; b < dataBlocks.length; b++) {
            if (col < dataBlocks[b].length) interleaved.push(dataBlocks[b][col]);
        }
    }
    for (let col = 0; col < ecPerBlock; col++) {
        for (let b = 0; b < ecBlocks.length; b++) {
            interleaved.push(ecBlocks[b][col]);
        }
    }

    return interleaved;
}

function buildMatrix(version) {
    const size = version * 4 + 17;
    const modules = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const setFunc = (r, c, val) => {
        if (r >= 0 && r < size && c >= 0 && c < size) {
            modules[r][c] = val ? 1 : 0;
            isFunc[r][c] = 1;
        }
    };

    const drawFinder = (r0, c0) => {
        for (let dr = -1; dr <= 7; dr++) {
            for (let dc = -1; dc <= 7; dc++) {
                const r = r0 + dr;
                const c = c0 + dc;
                if (r < 0 || r >= size || c < 0 || c >= size) continue;
                const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
                const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
                const inCore = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
                setFunc(r, c, inOuter && (onBorder || inCore));
            }
        }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    const alignCoords = ALIGNMENT_POSITIONS[version];
    for (const rCenter of alignCoords) {
        for (const cCenter of alignCoords) {
            if (isFunc[rCenter][cCenter]) continue;
            for (let dr = -2; dr <= 2; dr++) {
                for (let dc = -2; dc <= 2; dc++) {
                    const isDark =
                        Math.abs(dr) === 2 ||
                        Math.abs(dc) === 2 ||
                        (dr === 0 && dc === 0);
                    setFunc(rCenter + dr, cCenter + dc, isDark);
                }
            }
        }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
        if (!isFunc[6][i]) setFunc(6, i, i % 2 === 0);
        if (!isFunc[i][6]) setFunc(i, 6, i % 2 === 0);
    }

    // Dark module
    setFunc(size - 8, 8, 1);

    // Reserve format info spots
    for (let i = 0; i < 9; i++) {
        if (i !== 6) {
            isFunc[8][i] = 1;
            isFunc[i][8] = 1;
        }
    }
    for (let i = 0; i < 8; i++) {
        isFunc[8][size - 1 - i] = 1;
        if (i < 7) isFunc[size - 1 - i][8] = 1;
    }

    // Reserve version info spots (V7+)
    if (version >= 7) {
        let rem = version;
        for (let i = 0; i < 12; i++) {
            rem = (rem << 1) ^ ((rem >> 11) * 0x1f25);
        }
        const verBits = (version << 12) | rem;
        for (let i = 0; i < 18; i++) {
            const bit = (verBits >> i) & 1;
            const a = size - 11 + (i % 3);
            const b = Math.floor(i / 3);
            setFunc(a, b, bit);
            setFunc(b, a, bit);
        }
    }

    return { size, modules, isFunc };
}

function placeDataBits(matrix, codewords) {
    const { size, modules, isFunc } = matrix;
    let bitIdx = 0;
    const totalBits = codewords.length * 8;

    let upward = true;
    for (let right = size - 1; right >= 1; right -= 2) {
        if (right === 6) right = 5;
        for (let step = 0; step < size; step++) {
            const r = upward ? size - 1 - step : step;
            for (let side = 0; side < 2; side++) {
                const c = right - side;
                if (!isFunc[r][c]) {
                    let bit = 0;
                    if (bitIdx < totalBits) {
                        const byteIndex = bitIdx >> 3;
                        const bitPos = 7 - (bitIdx & 7);
                        bit = (codewords[byteIndex] >> bitPos) & 1;
                        bitIdx++;
                    }
                    modules[r][c] = bit;
                }
            }
        }
        upward = !upward;
    }
}

function applyFormatAndMask(modules, isFunc, size, maskId) {
    const masked = modules.map((row) => Int8Array.from(row));

    const maskFn = (r, c) => {
        switch (maskId) {
            case 0: return (r + c) % 2 === 0;
            case 1: return r % 2 === 0;
            case 2: return c % 3 === 0;
            case 3: return (r + c) % 3 === 0;
            case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
            case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
            case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
            case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
            default: return false;
        }
    };

    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            if (!isFunc[r][c] && maskFn(r, c)) {
                masked[r][c] ^= 1;
            }
        }
    }

    // Format info: ECC Level L = 01
    const data5 = (0b01 << 3) | maskId;
    let rem = data5;
    for (let i = 0; i < 10; i++) {
        rem = (rem << 1) ^ ((rem >> 9) * 0x537);
    }
    const formatBits = ((data5 << 10) | rem) ^ 0x5412;

    for (let i = 0; i <= 5; i++) masked[8][i] = (formatBits >> (14 - i)) & 1;
    masked[8][7] = (formatBits >> 8) & 1;
    masked[8][8] = (formatBits >> 7) & 1;
    masked[7][8] = (formatBits >> 6) & 1;
    for (let i = 0; i <= 5; i++) masked[i][8] = (formatBits >> i) & 1;

    for (let i = 0; i < 8; i++) masked[8][size - 1 - i] = (formatBits >> i) & 1;
    for (let i = 8; i < 15; i++) masked[size - 15 + i][8] = (formatBits >> i) & 1;

    return masked;
}

function scoreMask(grid, size) {
    let penalty = 0;

    // Rule 1: 5+ consecutive same-color modules
    for (let r = 0; r < size; r++) {
        let run = 1;
        for (let c = 1; c < size; c++) {
            if (grid[r][c] === grid[r][c - 1]) {
                run++;
            } else {
                if (run >= 5) penalty += 3 + (run - 5);
                run = 1;
            }
        }
        if (run >= 5) penalty += 3 + (run - 5);
    }
    for (let c = 0; c < size; c++) {
        let run = 1;
        for (let r = 1; r < size; r++) {
            if (grid[r][c] === grid[r - 1][c]) {
                run++;
            } else {
                if (run >= 5) penalty += 3 + (run - 5);
                run = 1;
            }
        }
        if (run >= 5) penalty += 3 + (run - 5);
    }

    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
        for (let c = 0; c < size - 1; c++) {
            const v = grid[r][c];
            if (v === grid[r][c + 1] && v === grid[r + 1][c] && v === grid[r + 1][c + 1]) {
                penalty += 3;
            }
        }
    }

    // Rule 4: Dark balance
    let darkCount = 0;
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) darkCount += grid[r][c];
    }
    const percent = (darkCount * 100) / (size * size);
    const k = Math.floor(Math.abs(percent - 50) / 5);
    penalty += k * 10;

    return penalty;
}

export function generateQRMatrix(text) {
    const encoder = new TextEncoder();
    let utf8Bytes = encoder.encode(String(text));

    let version = getVersionForByteLength(utf8Bytes.length);
    if (version === -1) {
        // Safely trim oversized strings so QR always generates cleanly
        utf8Bytes = utf8Bytes.slice(0, 360);
        version = getVersionForByteLength(utf8Bytes.length);
    }

    const codewords = encodeDataBytes(utf8Bytes, version);
    const matrix = buildMatrix(version);
    placeDataBits(matrix, codewords);

    let bestGrid = null;
    let bestScore = Infinity;

    for (let maskId = 0; maskId < 8; maskId++) {
        const candidate = applyFormatAndMask(matrix.modules, matrix.isFunc, matrix.size, maskId);
        const s = scoreMask(candidate, matrix.size);
        if (s < bestScore) {
            bestScore = s;
            bestGrid = candidate;
        }
    }

    return { size: matrix.size, modules: bestGrid };
}

export function generateQRSVG(text, pixelSize = 240) {
    const { size, modules } = generateQRMatrix(text);
    const quiet = 4;
    const total = size + quiet * 2;

    let pathData = "";
    for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
            if (modules[r][c] === 1) {
                pathData += `M${c + quiet},${r + quiet}h1v1h-1z`;
            }
        }
    }

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${pixelSize}" height="${pixelSize}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#ffffff"/><path d="${pathData}" fill="#0b1729"/></svg>`;
}

export function generateQRDataURL(text, pixelSize = 240) {
    const svg = generateQRSVG(text, pixelSize);
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}
