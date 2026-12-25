// ============================================================================
// advancedTechniques.js — The technique lessons of the Library
// Every lesson is a list of real folding steps for the planar engine, so what is
// shown is what the studio's own tools would fold, and any lesson can be carried on
// by hand. Two tessellations move many panels at once and bring their own exact motion.
// ============================================================================

import { v3, splitPolygonByPlane, easeInOutCubic } from './math3d.js';

const SQUARE_SHEET = { width: 2, height: 2, rotationDeg: 0 };
const DIAMOND_SHEET = { width: 2, height: 2, rotationDeg: 45 };
const HALF_DIAGONAL = Math.SQRT2;
// Landmarks of a Square Base folded from a 2 × 2 sheet: its lower tip, and the petal crease
const BASE_TIP = Math.SQRT1_2;
const PETAL_Y = Math.SQRT1_2 * (Math.SQRT2 - 1);
const PETAL_X = Math.SQRT1_2 * (2 - Math.SQRT2);

/** One fold of a symmetric pair, on the flap under `spot` */
const flapFold = (p1, p2, side, spot) => ({
  p1, p2, side, foldType: 'valley', angleDeg: 180, layerScope: 'top', seedPoint: [spot[0], spot[1], 0],
});

const TURN_OVER = { type: 'flip', axis: 'y' };

// Steps shared by the crane and the lessons that start from the same base
export const KITE_CREASES = {
  type: 'multiFold',
  isPrecrease: true,
  folds: [
    flapFold([0, -BASE_TIP], [PETAL_X, PETAL_Y], -1, [0.5, 0.1]),
    flapFold([0, -BASE_TIP], [-PETAL_X, PETAL_Y], 1, [-0.5, 0.1]),
  ],
};
export const PETAL_LIFT = {
  type: 'petal', foldDir: 'valley', p1: [-PETAL_X, PETAL_Y], p2: [PETAL_X, PETAL_Y], side: -1,
  angleDeg: 180, layerScope: 'top', seedPoint: [0, -0.4, 0],
};

const PRELIMINARY_BASE_TECHNIQUE = {
  id: 'tech-preliminary',
  category: 'technique',
  group: '3d',
  name: '사각 주머니 접기',
  enName: 'Preliminary / Square Base',
  badge: '핵심 기본형',
  difficulty: '중급',
  summary: '종이학과 개구리 등 수많은 전통 작품의 토대가 되는 4겹 사각 주머니입니다. 예비선 네 개를 만든 뒤 네 모서리를 한꺼번에 모읍니다.',
  symbol: '대각선 계곡 + 십자 산 동시 입체 접기',
  usage: '종이학(학 기본형), 개구리, 연꽃, 별, 풍선',
  defaultCamera: { yaw: 0.48, pitch: 0.44 },
  paper: SQUARE_SHEET,
  steps: [
    { type: 'precrease', p1: [-1, -1], p2: [1, 1], side: -1, label: '대각선 예비선', technique: '접었다 펴기', desc: '한쪽 대각선을 앞으로 접었다 폅니다.' },
    { type: 'precrease', p1: [-1, 1], p2: [1, -1], side: -1, label: '반대쪽 대각선 예비선', technique: '접었다 펴기', desc: '반대쪽 대각선도 앞으로 접었다 펴서 X자 선을 만듭니다.' },
    { type: 'precrease', foldDir: 'mountain', p1: [0, -1], p2: [0, 1], side: -1, label: '세로 산 접기 예비선', technique: '산 접기 예비선', desc: '세로 중심선은 뒤로 접었다 폅니다.' },
    { type: 'precrease', foldDir: 'mountain', p1: [-1, 0], p2: [1, 0], side: 1, label: '가로 산 접기 예비선', technique: '산 접기 예비선', desc: '가로 중심선도 뒤로 접었다 폅니다. 십자 선이 능선이 됩니다.' },
    { type: 'preliminaryBase', label: '네 모서리 모아 사각 주머니', technique: '사각 주머니', desc: '네 모서리를 한 점으로 모으면 8개 삼각형이 함께 접혀 사각 주머니가 됩니다.' },
  ],
};

const WATERBOMB_BASE_TECHNIQUE = {
  id: 'tech-waterbomb',
  category: 'technique',
  group: '3d',
  name: '삼각 주머니 접기',
  enName: 'Waterbomb Base',
  badge: '핵심 기본형',
  difficulty: '중급',
  summary: '가로·세로 중심선은 계곡 접기, 양 대각선은 산 접기로 예비선을 만든 뒤 양옆을 안으로 밀어 넣어 삼각 주머니를 완성합니다.',
  symbol: '십자 계곡 + 대각선 산 동시 입체 접기',
  usage: '물풍선, 종이 꽃, 나비, 개구리, 상자',
  defaultCamera: { yaw: 0.48, pitch: 0.44 },
  paper: SQUARE_SHEET,
  steps: [
    { type: 'precrease', p1: [0, -1], p2: [0, 1], side: -1, label: '세로 예비선', technique: '접었다 펴기', desc: '세로 중심선을 앞으로 접었다 폅니다.' },
    { type: 'precrease', p1: [-1, 0], p2: [1, 0], side: 1, label: '가로 예비선', technique: '접었다 펴기', desc: '가로 중심선도 앞으로 접었다 펴서 십자 선을 만듭니다.' },
    { type: 'precrease', foldDir: 'mountain', p1: [-1, -1], p2: [1, 1], side: -1, label: '대각선 산 접기 예비선', technique: '산 접기 예비선', desc: '한쪽 대각선은 뒤로 접었다 폅니다.' },
    { type: 'precrease', foldDir: 'mountain', p1: [-1, 1], p2: [1, -1], side: -1, label: '반대쪽 대각선 산 접기 예비선', technique: '산 접기 예비선', desc: '반대쪽 대각선도 뒤로 접었다 폅니다. 대각선이 능선이 됩니다.' },
    { type: 'waterbombBase', label: '양옆을 밀어 넣어 삼각 주머니', technique: '삼각 주머니', desc: '양옆을 안으로 밀어 넣으면 8개 삼각형이 함께 접혀 삼각 주머니가 됩니다.' },
  ],
};

const SQUASH_FOLD_TECHNIQUE = {
  id: 'tech-squash',
  category: 'technique',
  group: '3d',
  name: '눌러 접기',
  enName: 'Squash Fold',
  badge: '입체 기법',
  difficulty: '중급',
  summary: '주머니 모양으로 겹쳐진 날개를 벌려 가운데 선을 따라 납작하게 눌러 접는 핵심 입체 기법입니다. 앞뒤로 한 번씩 하면 삼각 주머니가 됩니다.',
  symbol: '화살표로 주머니 내부를 벌려 누름',
  usage: '사각 주머니, 개구리 기본형, 종이학, 연꽃',
  defaultCamera: { yaw: 0.42, pitch: 0.48 },
  paper: SQUARE_SHEET,
  steps: [
    { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180, label: '세로 반 접기', technique: '계곡 접기', desc: '오른쪽 절반을 왼쪽으로 접습니다.' },
    { type: 'valley', p1: [-1, 0], p2: [0, 0], side: -1, angleDeg: 180, label: '가로 반 접기', technique: '계곡 접기', desc: '아래쪽 절반을 위로 접어 4겹 정사각형을 만듭니다. 맨 위 두 겹이 주머니입니다.' },
    { type: 'squash', foldDir: 'valley', p1: [0, 0], p2: [-1, 1], side: -1, angleDeg: 180, layerScope: 'top', seedPoint: [-0.2, 0.8, 0], label: '주머니 벌려 눌러 접기', technique: '눌러 접기', desc: '맨 위 날개를 세우고 주머니를 벌린 뒤, 능선을 눌러 삼각형으로 납작하게 폅니다.' },
    { ...TURN_OVER, label: '뒤집기', technique: '뒤집기', desc: '종이를 뒤집어 반대쪽 주머니가 위로 오게 합니다.' },
    { type: 'squash', foldDir: 'valley', p1: [0, 0], p2: [1, 1], side: 1, angleDeg: 180, layerScope: 'top', seedPoint: [0.2, 0.8, 0], label: '뒷면도 눌러 접기', technique: '눌러 접기', desc: '반대쪽도 똑같이 벌려 누르면 삼각 주머니가 됩니다.' },
  ],
};

const PETAL_FOLD_TECHNIQUE = {
  id: 'tech-petal',
  category: 'technique',
  group: '3d',
  name: '꽃잎 접기',
  enName: 'Petal Fold',
  badge: '학 기본형 핵심',
  difficulty: '고급',
  summary: '예비선(아이스크림 접기)을 만든 뒤 아래 꼭짓점을 위로 들어 올리면서 양옆 날개를 안쪽으로 동시에 접어 넣는 종이학의 핵심 기법입니다.',
  symbol: '아래 꼭짓점을 위로 들어 올리며 양옆을 중심으로 모음',
  usage: '종이학(학 기본형), 백합, 나비, 용',
  defaultCamera: { yaw: 0.45, pitch: 0.35 },
  paper: SQUARE_SHEET,
  steps: [
    { type: 'preliminaryBase', label: '사각 주머니 준비', technique: '사각 주머니', desc: '열린 쪽이 아래로 오도록 사각 주머니를 접습니다.' },
    { ...KITE_CREASES, label: '아이스크림 접기 예비선', technique: '접었다 펴기', desc: '앞쪽 한 겹의 양 변을 중심선에 맞춰 접었다 폅니다.' },
    { type: 'precrease', p1: [-PETAL_X, PETAL_Y], p2: [PETAL_X, PETAL_Y], side: 1, label: '위쪽 삼각 예비선', technique: '접었다 펴기', desc: '위쪽 꼭짓점을 앞으로 접었다 펴서 꽃잎이 꺾일 자리를 만듭니다.' },
    { ...PETAL_LIFT, label: '꽃잎 들어 올리기', technique: '꽃잎 접기', desc: '아래 꼭짓점 한 겹을 위로 들어 올리면 양옆이 저절로 가운데로 모입니다. 그대로 납작하게 누릅니다.' },
  ],
};

const INSIDE_REVERSE_TECHNIQUE = {
  id: 'tech-reverse',
  category: 'technique',
  group: '3d',
  name: '안쪽 뒤집어 접기',
  enName: 'Inside Reverse Fold',
  badge: '입체 반전 기법',
  difficulty: '중급',
  summary: '접혀 있는 종이의 등(능선)을 살짝 벌린 뒤, 끝부분을 안쪽으로 밀어 넣어 산 접기와 계곡 접기를 반전시키는 기법입니다.',
  symbol: '능선을 벌려 끝부분을 두 겹 사이 안쪽으로 접어 넣음',
  usage: '종이학의 목·꼬리·부리, 새, 공룡, 동물 다리',
  defaultCamera: { yaw: 0.55, pitch: 0.32 },
  paper: DIAMOND_SHEET,
  steps: [
    { type: 'valley', p1: [0, -1.42], p2: [0, 1.42], side: -1, angleDeg: 180, label: '대각선 반 접기', technique: '계곡 접기', desc: '오른쪽 꼭짓점을 왼쪽으로 접어 두 겹 삼각형을 만듭니다. 오른쪽 변이 등(능선)입니다.' },
    { type: 'precrease', p1: [-0.7, 1.1], p2: [0.1, -0.043], side: 1, label: '꺾일 자리 예비선', technique: '접었다 펴기', desc: '위쪽 끝을 비스듬히 접었다 펴서 꺾일 선을 만듭니다.' },
    { type: 'insideReverse', foldDir: 'valley', p1: [-0.7, 1.1], p2: [0.1, -0.043], side: 1, angleDeg: 180, layerScope: 'all', seedPoint: [-0.05, 1, 0], label: '끝을 두 겹 사이로 밀어 넣기', technique: '안쪽 뒤집어 접기', desc: '두 겹을 살짝 벌리고 끝을 안으로 밀어 넣어 능선을 뒤집은 뒤 납작하게 닫습니다.' },
  ],
};

const OUTSIDE_REVERSE_TECHNIQUE = {
  id: 'tech-outside-reverse',
  category: 'technique',
  group: '3d',
  name: '바깥쪽 뒤집어 접기',
  enName: 'Outside Reverse Fold',
  badge: '입체 반전 기법',
  difficulty: '중급',
  summary: '접혀 있는 끝부분의 양쪽 날개를 바깥쪽으로 벌린 뒤, 본체의 바깥을 감싸며 반대로 뒤집어 접는 기법입니다.',
  symbol: '양쪽 겹을 바깥으로 감싸며 능선을 반전',
  usage: '새 머리·부리, 동물 다리·뿔, 곤충 집게',
  defaultCamera: { yaw: 0.56, pitch: 0.34 },
  paper: DIAMOND_SHEET,
  steps: [
    { type: 'valley', p1: [0, -1.42], p2: [0, 1.42], side: -1, angleDeg: 180, label: '대각선 반 접기', technique: '계곡 접기', desc: '오른쪽 꼭짓점을 왼쪽으로 접어 두 겹 삼각형을 만듭니다. 오른쪽 변이 등(능선)입니다.' },
    { type: 'precrease', p1: [-0.9, 0.3], p2: [0.2, 0.75], side: 1, label: '꺾일 자리 예비선', technique: '접었다 펴기', desc: '위쪽 끝을 비스듬히 접었다 펴서 꺾일 선을 만듭니다.' },
    { type: 'outsideReverse', foldDir: 'valley', p1: [-0.9, 0.3], p2: [0.2, 0.75], side: 1, angleDeg: 180, layerScope: 'all', seedPoint: [-0.05, 1.2, 0], label: '끝을 뒤집어 바깥으로 감싸기', technique: '바깥 뒤집어 접기', desc: '끝의 두 겹을 앞뒤로 벌려 몸통 바깥을 감싸며 뒤집은 뒤 납작하게 닫습니다.' },
  ],
};

const RABBIT_EAR_TECHNIQUE = {
  id: 'tech-rabbit-ear',
  category: 'technique',
  group: '3d',
  name: '토끼귀 접기',
  enName: 'Rabbit Ear Fold',
  badge: '각이등분 입체 기법',
  difficulty: '고급',
  summary: '삼각형의 세 각을 이등분하는 선이 만나는 점을 중심으로 접고, 남는 부분을 토끼 귀처럼 세워 한쪽으로 눕히는 기법입니다. 위아래로 하면 물고기 기본형이 됩니다.',
  symbol: '세 각이등분선이 한 점(내심)에서 모여 3D 귀를 형성',
  usage: '동물 귀·다리·꼬리, 곤충 더듬이, 물고기 기본형',
  defaultCamera: { yaw: 0.38, pitch: 0.52 },
  paper: DIAMOND_SHEET,
  steps: [
    { type: 'precrease', p1: [-HALF_DIAGONAL, 0], p2: [HALF_DIAGONAL, 0], side: 1, label: '가로 대각선 예비선', technique: '접었다 펴기', desc: '위 꼭짓점을 아래로 접었다 펴서 삼각형의 밑변을 만듭니다.' },
    { type: 'precrease', p1: [HALF_DIAGONAL, 0], p2: [-0.5858, 0.8284], side: -1, label: '오른쪽 각 이등분선', technique: '접었다 펴기', desc: '오른쪽 위 변을 가로선에 맞춰 접었다 폅니다.' },
    { type: 'precrease', p1: [-HALF_DIAGONAL, 0], p2: [0.5858, 0.8284], side: 1, label: '왼쪽 각 이등분선', technique: '접었다 펴기', desc: '왼쪽 위 변도 가로선에 맞춰 접었다 폅니다. 두 선이 만나는 점이 중심입니다.' },
    { type: 'rabbitEar', foldDir: 'valley', p1: [-HALF_DIAGONAL, 0], p2: [HALF_DIAGONAL, 0], side: 1, angleDeg: 180, layerScope: 'all', seedPoint: [0, 1, 0], label: '귀를 세워 눕히기', technique: '토끼귀 접기', desc: '두 변을 함께 가로선으로 모으면 가운데가 귀처럼 섭니다. 그 귀를 한쪽으로 눕힙니다.' },
    { type: 'rabbitEar', foldDir: 'valley', p1: [-HALF_DIAGONAL, 0], p2: [HALF_DIAGONAL, 0], side: -1, angleDeg: 180, layerScope: 'all', seedPoint: [0, -1, 0], label: '아래쪽도 토끼귀 접기', technique: '토끼귀 접기', desc: '아래쪽 삼각형도 똑같이 접으면 물고기 기본형이 됩니다.' },
  ],
};

const CRIMP_FOLD_TECHNIQUE = {
  id: 'tech-crimp',
  category: 'technique',
  group: '3d',
  name: '크림프 접기',
  enName: 'Crimp Fold',
  badge: '복합 반전 기법',
  difficulty: '중급',
  summary: '한 점에서 갈라지는 두 선을 따라 안쪽 뒤집어 접기를 두 번 이어서, 목·꼬리·다리의 방향을 꺾는 기법입니다.',
  symbol: '한 점에서 갈라지는 뒤집어 접기 한 쌍',
  usage: '공룡 목·꼬리, 새 목선, 동물 몸통·다리',
  defaultCamera: { yaw: 0.42, pitch: 0.32 },
  paper: DIAMOND_SHEET,
  steps: [
    { type: 'valley', p1: [-HALF_DIAGONAL, 0], p2: [HALF_DIAGONAL, 0], side: 1, angleDeg: 180, label: '대각선 반 접기', technique: '계곡 접기', desc: '위 꼭짓점을 아래로 접어 두 겹 삼각형을 만듭니다. 위쪽 변이 등(능선)입니다.' },
    { type: 'precrease', p1: [0.25, 0], p2: [0.5, -1], side: 1, label: '첫 번째 예비선', technique: '접었다 펴기', desc: '꺾을 자리에 비스듬한 선을 접었다 폅니다.' },
    { type: 'insideReverse', foldDir: 'valley', p1: [0.25, 0], p2: [0.5, -1], side: 1, angleDeg: 180, layerScope: 'all', seedPoint: [1, -0.1, 0], label: '첫 번째 뒤집어 접기', technique: '안쪽 뒤집어 접기', desc: '오른쪽 끝을 두 겹 사이로 밀어 넣습니다.' },
    { type: 'insideReverse', foldDir: 'valley', p1: [0.25, 0], p2: [0.36, -0.86], side: -1, angleDeg: 180, layerScope: 'all', seedPoint: [-0.5, -0.6, 0], label: '되돌려 꺾기 (크림프 완성)', technique: '크림프 접기', desc: '들어간 끝을 조금 다른 각도로 다시 뒤집어 꺼내면, 끝의 방향이 꺾이면서 단이 생깁니다.' },
  ],
};

const SWIVEL_FOLD_TECHNIQUE = {
  id: 'tech-swivel',
  category: 'technique',
  group: 'advanced',
  name: '회전 접기',
  enName: 'Swivel Fold',
  badge: '고급 복합 기법',
  difficulty: '고급',
  summary: '한 꼭짓점(피벗)을 축으로 날개를 돌리면서, 벌어지는 부채꼴을 함께 접어 새로운 사선 능선으로 납작하게 누르는 기법입니다.',
  symbol: '한 꼭짓점을 축으로 들어 올리며 회전시켜 누름',
  usage: '공룡·동물 다리, 날개 각도 변형, 기하학 작품',
  defaultCamera: { yaw: 0.36, pitch: 0.42 },
  paper: DIAMOND_SHEET,
  steps: [
    { type: 'precrease', p1: [0, -HALF_DIAGONAL], p2: [0, HALF_DIAGONAL], side: -1, label: '세로 중심 예비선', technique: '접었다 펴기', desc: '세로 대각선을 접었다 폅니다.' },
    {
      type: 'multiFold',
      label: '아이스크림 접기',
      technique: '계곡 접기',
      desc: '아래쪽 두 변을 중심선에 맞춰 접습니다. 아래 꼭짓점이 피벗이 됩니다.',
      folds: [
        { p1: [0, -HALF_DIAGONAL], p2: [0.5858, 0], side: -1, foldType: 'valley', angleDeg: 180 },
        { p1: [0, -HALF_DIAGONAL], p2: [-0.5858, 0], side: 1, foldType: 'valley', angleDeg: 180 },
      ],
    },
    { type: 'swivel', foldDir: 'valley', p1: [0, -HALF_DIAGONAL], p2: [0.35, 0.2], side: -1, angleDeg: 180, layerScope: 'top', seedPoint: [0.5, 0.4, 0], label: '피벗을 축으로 돌려 접기', technique: '회전 접기', desc: '아래 꼭짓점을 축으로 오른쪽을 돌리면서, 사이의 부채꼴을 함께 접어 납작하게 누릅니다.' },
  ],
};

const OPEN_SINK_TECHNIQUE = {
  id: 'tech-open-sink',
  category: 'technique',
  group: 'advanced',
  name: '열린 싱크 접기',
  enName: 'Open Sink Fold',
  badge: '고급 3D 기법',
  difficulty: '고급',
  summary: '삼각 주머니의 뾰족한 꼭대기를 수평 예비선에서 안쪽으로 뒤집어 밀어 넣어 평평한 꼭대기를 만드는 대표 고급 기법입니다.',
  symbol: '수평 예비선 기준으로 꼭짓점을 내부로 함몰',
  usage: '복잡한 동물·곤충, 6각형 상자, 카와사키 장미, 용',
  defaultCamera: { yaw: 0.62, pitch: 0.46 },
  paper: SQUARE_SHEET,
  steps: [
    { type: 'waterbombBase', label: '삼각 주머니 준비', technique: '삼각 주머니', desc: '꼭대기가 닫힌 삼각 주머니를 접습니다.' },
    { type: 'precrease', p1: [-0.4, 0.1], p2: [0.4, 0.1], side: 1, label: '함몰 예비선', technique: '접었다 펴기', desc: '꼭대기를 앞으로 접었다 펴서 밀어 넣을 높이를 정합니다.' },
    { type: 'sink', foldDir: 'valley', p1: [-0.4, 0.1], p2: [0.4, 0.1], side: 1, angleDeg: 180, layerScope: 'all', seedPoint: [0, 0.4, 0], label: '꼭대기 안으로 밀어 넣기', technique: '열린 싱크', desc: '네 벽을 살짝 벌리고 꼭대기를 안쪽으로 뒤집어 넣은 뒤 다시 납작하게 닫습니다.' },
  ],
};

const CLOSED_SINK_TECHNIQUE = {
  id: 'tech-closed-sink',
  category: 'technique',
  group: 'advanced',
  name: '닫힌 싱크 접기',
  enName: 'Closed Sink Fold',
  badge: '마스터 기법',
  difficulty: '고급',
  summary: '꼭짓점을 완전히 펼치지 않고, 한쪽 능선은 닫아 둔 채 두 겹씩 맞붙은 끝을 안쪽으로 뒤집어 넣어 잠그는 고난도 싱크 기법입니다.',
  symbol: '한쪽 고정 상태에서 주머니 내부로 꼭짓점 반전',
  usage: '복합 곤충·갑충류, 용 비늘, 겹 잠금 구조',
  defaultCamera: { yaw: 0.5, pitch: 0.4 },
  paper: SQUARE_SHEET,
  steps: [
    { type: 'valley', p1: [-1, 0], p2: [1, 0], side: -1, angleDeg: 180, label: '가로 반 접기', technique: '계곡 접기', desc: '아래쪽 절반을 위로 접습니다. 아래쪽 능선은 끝까지 닫힌 채로 있습니다.' },
    { type: 'valley', p1: [0, 0], p2: [0, 1], side: -1, angleDeg: 180, label: '세로 반 접기', technique: '계곡 접기', desc: '오른쪽을 왼쪽으로 접어 4겹을 만듭니다. 오른쪽 아래가 막힌 꼭짓점입니다.' },
    { type: 'precrease', p1: [-0.5, 0], p2: [0, 0.5], side: -1, label: '함몰 예비선', technique: '접었다 펴기', desc: '막힌 꼭짓점을 접었다 펴서 밀어 넣을 선을 만듭니다.' },
    { type: 'insideReverse', foldDir: 'valley', p1: [-0.5, 0], p2: [0, 0.5], side: -1, angleDeg: 180, layerScope: 'all', seedPoint: [-0.05, 0.05, 0], label: '꼭짓점 밀어 넣어 잠그기', technique: '닫힌 싱크', desc: '두 겹씩 맞붙은 끝을 그대로 뒤집어 앞뒤 날개 사이에 넣고 닫습니다.' },
  ],
};

// The water bomb: both lower corners up, the side points in, the loose tips into the pockets
const BALLOON_CORNERS = { type: 'multiFold', folds: [flapFold([0, -0.5], [0.5, 0], -1, [0.6, -0.4]), flapFold([0, -0.5], [-0.5, 0], 1, [-0.6, -0.4])] };
const BALLOON_SIDES = { type: 'multiFold', folds: [flapFold([0.25, -0.5], [0.25, 0.5], -1, [0.4, 0]), flapFold([-0.25, -0.5], [-0.25, 0.5], 1, [-0.4, 0])] };
const balloonTuck = (k) => ({
  type: 'tuck', foldDir: 'valley', p1: [0, 0.25], p2: [0.25 * k, 0.25], side: k, angleDeg: 180, layerScope: 'top', seedPoint: [0.05 * k, 0.4, 0],
});

const POCKET_TUCK_TECHNIQUE = {
  id: 'tech-tuck',
  category: 'technique',
  group: 'advanced',
  name: '끼워 잠그기',
  enName: 'Pocket Tuck / Lock Fold',
  badge: '결합·모듈 기법',
  difficulty: '초급',
  summary: '풀이나 테이프 없이 종이 끝을 다른 겹의 주머니 속으로 밀어 넣어 단단히 잠그는 기술입니다. 물풍선이 풀리지 않는 비결입니다.',
  symbol: '화살표가 두 겹 사이 주머니 안으로 진입',
  usage: '물풍선, 유닛(모듈) 다면체, 종이 상자, 편지봉투',
  defaultCamera: { yaw: 0.45, pitch: 0.42 },
  paper: SQUARE_SHEET,
  steps: [
    { type: 'waterbombBase', label: '삼각 주머니 준비', technique: '삼각 주머니', desc: '삼각 주머니를 접습니다.' },
    { ...BALLOON_CORNERS, label: '아래 모서리 올리기', technique: '계곡 접기', desc: '앞쪽 한 겹의 양 모서리를 꼭대기로 올려 접습니다.' },
    { ...BALLOON_SIDES, label: '양옆 모서리 가운데로', technique: '계곡 접기', desc: '좌우 모서리를 중심선에 맞춰 접습니다. 접힌 자리에 주머니가 생깁니다.' },
    { ...balloonTuck(1), label: '오른쪽 끝 끼워 넣기', technique: '끼워 접기', desc: '꼭대기의 오른쪽 끝을 접어 바로 아래 주머니 속으로 밀어 넣습니다.' },
    { ...balloonTuck(-1), label: '왼쪽 끝 끼워 잠그기', technique: '끼워 접기', desc: '왼쪽 끝도 주머니에 밀어 넣으면 풀리지 않게 잠깁니다.' },
  ],
};

const INFLATE_3D_TECHNIQUE = {
  id: 'tech-inflate',
  category: 'technique',
  group: 'advanced',
  name: '입체 부풀리기',
  enName: '3D Inflate (Waterbomb)',
  badge: '입체 성형 기법',
  difficulty: '중급',
  summary: '전통 물풍선을 끝까지 접은 뒤 아래 구멍으로 바람을 불어넣어, 납작한 육각형을 정육면체로 부풀립니다.',
  symbol: '구멍에 공기 주입 화살표 (Inflate)',
  usage: '종이 물풍선, 복주머니, 입체 주사위, 토끼·개구리',
  defaultCamera: { yaw: 0.6, pitch: 0.44 },
  paper: SQUARE_SHEET,
  steps: [
    { type: 'waterbombBase', label: '삼각 주머니 준비', technique: '삼각 주머니', desc: '삼각 주머니를 접습니다.' },
    { ...BALLOON_CORNERS, label: '앞쪽 모서리 올리기', technique: '계곡 접기', desc: '앞쪽 한 겹의 양 모서리를 꼭대기로 올려 접습니다.' },
    { ...BALLOON_SIDES, label: '앞쪽 양옆 가운데로', technique: '계곡 접기', desc: '좌우 모서리를 중심선에 맞춰 접습니다.' },
    { ...balloonTuck(1), label: '앞쪽 오른쪽 끝 끼우기', technique: '끼워 접기', desc: '꼭대기의 오른쪽 끝을 주머니 속으로 밀어 넣습니다.' },
    { ...balloonTuck(-1), label: '앞쪽 왼쪽 끝 끼우기', technique: '끼워 접기', desc: '왼쪽 끝도 주머니 속으로 밀어 넣습니다.' },
    { ...TURN_OVER, label: '뒤집기', technique: '뒤집기', desc: '종이를 뒤집어 뒷면도 같은 순서로 접습니다.' },
    { ...BALLOON_CORNERS, label: '뒤쪽 모서리 올리기', technique: '계곡 접기', desc: '남은 양 모서리를 꼭대기로 올려 접습니다.' },
    { ...BALLOON_SIDES, label: '뒤쪽 양옆 가운데로', technique: '계곡 접기', desc: '좌우 모서리를 중심선에 맞춰 접습니다.' },
    { ...balloonTuck(1), label: '뒤쪽 오른쪽 끝 끼우기', technique: '끼워 접기', desc: '오른쪽 끝을 주머니 속으로 밀어 넣습니다.' },
    { ...balloonTuck(-1), label: '뒤쪽 왼쪽 끝 끼우기', technique: '끼워 접기', desc: '왼쪽 끝도 끼우면 물풍선이 납작하게 완성됩니다.' },
    { type: 'shape3d', mode: 'inflate', label: '바람 불어 정육면체로', technique: '3D 부풀리기', desc: '아래 구멍으로 바람을 불어넣으면 접힌 옆면이 밀려 나와 정육면체가 됩니다!' },
  ],
};

// ============================================================================
// Miura-ori: one square sheet of 4 × 4 panels that all move together
// ============================================================================
const MIURA_ANGLE = 72 * Math.PI / 180;
const MIURA_COLS = 4, MIURA_ROWS = 4;
// Panel sides chosen so the trimmed sheet is exactly 2 × 2
const MIURA_B = 2 / (MIURA_ROWS * Math.sin(MIURA_ANGLE));
const MIURA_A = (2 + MIURA_B * Math.cos(MIURA_ANGLE)) / MIURA_COLS;

/** The 16 panels on the flat sheet, the outer columns trimmed to a straight edge */
const MIURA_PANELS = (() => {
  const slant = MIURA_B * Math.cos(MIURA_ANGLE), rise = MIURA_B * Math.sin(MIURA_ANGLE);
  const corner = (i, j) => v3(i * MIURA_A + (j % 2 ? slant : 0), j * rise, 0);
  const panels = [];
  for (let j = 0; j < MIURA_ROWS; j++) {
    for (let i = 0; i < MIURA_COLS; i++) {
      const o = corner(i, j), a = corner(i + 1, j), b = corner(i, j + 1);
      let pts = [o, a, corner(i + 1, j + 1), b];
      if (i === 0) pts = splitPolygonByPlane(pts, pts.map(() => ({ u: 0, v: 0 })), v3(slant, 0, 0), v3(1, 0, 0)).pos.pts;
      if (i === MIURA_COLS - 1) pts = splitPolygonByPlane(pts, pts.map(() => ({ u: 0, v: 0 })), v3(slant + 2, 0, 0), v3(1, 0, 0)).neg.pts;
      panels.push({
        i, j,
        uvs: pts.map(p => ({ u: (p.x - slant) / 2, v: p.y / 2 })),
        // Position inside the panel: `t` rows up, `s` columns along
        spots: pts.map(p => { const t = (p.y - o.y) / rise; return { t, s: (p.x - o.x - t * (b.x - o.x)) / MIURA_A }; }),
      });
    }
  }
  return panels;
})();

const MIURA_CREASES = (() => {
  const list = [];
  for (const p of MIURA_PANELS) {
    const edge = (test, type) => {
      const on = p.uvs.filter((_, k) => test(p.spots[k]));
      if (on.length === 2) list.push({ u1: on[0].u, v1: on[0].v, u2: on[1].u, v2: on[1].v, type });
    };
    if (p.i < MIURA_COLS - 1) edge(q => Math.abs(q.s - 1) < 1e-6, p.i % 2 === 0 ? 'mountain' : 'valley');
    if (p.j < MIURA_ROWS - 1) edge(q => Math.abs(q.t - 1) < 1e-6, (p.i + p.j) % 2 === 0 ? 'valley' : 'mountain');
  }
  return list;
})();

const MIURA_ORI_TECHNIQUE = {
  id: 'tech-miura',
  category: 'technique',
  group: 'advanced',
  name: '미우라 접기',
  enName: 'Miura-ori Tessellation',
  badge: '우주·수학 강체 기법',
  difficulty: '고급',
  summary: '일본 우주항공공학자 미우라 코료가 고안한 테셀레이션입니다. 한쪽을 밀거나 당기는 한 번의 움직임으로 16개 면이 휘거나 늘어나지 않고 함께 접히고 펼쳐집니다.',
  symbol: '교대 산·계곡 지그재그 평행사변형 격자',
  usage: '인공위성 태양전지판(JAXA/NASA), 접이식 지도, 건축 파사드',
  defaultCamera: { yaw: 0.48, pitch: 0.62 },
  paper: SQUARE_SHEET,
  steps: [
    { label: '지그재그 예비선 확인', technique: '테셀레이션 격자', desc: '72° 기울기의 선이 산·계곡으로 번갈아 놓인 전개도입니다. 살짝 접었다 펴서 선을 살립니다.' },
    { label: '가로세로 함께 접기 (50%)', technique: '미우라 접기', desc: '한 번 밀면 모든 면이 늘어나거나 휘지 않고 동시에 물결 모양으로 접힙니다.' },
    { label: '작게 포개기', technique: '완전 수축', desc: '가로와 세로가 함께 줄어들어 우주 태양전지판처럼 작게 포개집니다.' },
  ],
  evaluate(stepIdx, t) {
    const e = easeInOutCubic(t);
    const deg = Math.PI / 180;
    // The tilt of the ridges is the only freedom the sheet has
    const tilt = stepIdx === 0 ? 40 * deg * Math.sin(Math.PI * e) : stepIdx === 1 ? 46 * deg * e : (46 + 21.5 * e) * deg;
    const along = MIURA_A * Math.cos(tilt), lift = MIURA_A * Math.sin(tilt);
    const vx = Math.cos(MIURA_ANGLE) / Math.cos(tilt), vy = Math.sqrt(1 - vx * vx);
    const slant = MIURA_B * vx, rise = MIURA_B * vy;
    const grid = (i, j) => v3(i * along + (j % 2 ? slant : 0), j * rise, i % 2 ? lift : 0);
    const mid = v3((MIURA_COLS * along + slant) / 2, MIURA_ROWS * rise / 2, lift / 2);

    const faces = MIURA_PANELS.map((panel) => {
      const o = grid(panel.i, panel.j), a = grid(panel.i + 1, panel.j), b = grid(panel.i, panel.j + 1);
      const at = (k, s, r) => o[k] + s * (a[k] - o[k]) + r * (b[k] - o[k]) - mid[k];
      return { pts: panel.spots.map(q => v3(at('x', q.s, q.t), at('y', q.s, q.t), at('z', q.s, q.t))), uvs: panel.uvs, layer: 0 };
    });
    return { faces, creases: MIURA_CREASES, guides: stepIdx < 2 ? creaseGuides(faces, MIURA_CREASES) : [] };
  },
};

/** Fold lines of the flat sheet, drawn where they are now */
function creaseGuides(faces, creases) {
  const spot = (u, v) => {
    for (const f of faces) {
      const k = f.uvs.findIndex(q => Math.abs(q.u - u) < 1e-6 && Math.abs(q.v - v) < 1e-6);
      if (k >= 0) return f.pts[k];
    }
    return null;
  };
  return creases.map(c => ({ p1: spot(c.u1, c.v1), p2: spot(c.u2, c.v2), type: c.type })).filter(g => g.p1 && g.p2);
}

// ============================================================================
// Square twist: the middle square turns and the four pleats close around it
// ============================================================================
const TWIST_H = 0.3; // half diagonal of the middle square on a 2 × 2 sheet, and the width of each pleat
// Stiff panels cannot make this fold: it only moves when every corner piece and every pleat also bends
// along one diagonal. With those bends all edge lengths stay exact; solved once for a turning sheet:
// [turn in degrees, end of the pleat on its near side (x y z), on its far side (x y z), sheet corner (x = y, z)]
const TWIST_PATH = [
  [0, 0.3, 1, 0, 0, 1, 0, 1, 0],
  [1, 0.2957, 0.9935, 0.05, 0.0057, 0.9885, 0.1264, 0.994, 0.0996],
  [2, 0.2904, 0.9845, 0.1, 0.0058, 0.9723, 0.1943, 0.9903, 0.1083],
  [3, 0.286, 0.9762, 0.1267, 0.0075, 0.9583, 0.2368, 0.9859, 0.1255],
  [5, 0.2795, 0.9573, 0.18, 0.0075, 0.9294, 0.3035, 0.9781, 0.1417],
  [7, 0.2732, 0.9404, 0.212, 0.0086, 0.9041, 0.3487, 0.9702, 0.1553],
  [9, 0.2692, 0.9225, 0.244, 0.0078, 0.8797, 0.3848, 0.963, 0.16],
  [12, 0.2642, 0.8978, 0.278, 0.007, 0.8477, 0.424, 0.9523, 0.1618],
  [15, 0.2614, 0.8743, 0.305, 0.0055, 0.8197, 0.4517, 0.9421, 0.1566],
  [18, 0.2628, 0.8503, 0.332, 0.0029, 0.7951, 0.4713, 0.9323, 0.1446],
  [22, 0.2674, 0.8205, 0.36, 0.0006, 0.7684, 0.487, 0.919, 0.1242],
  [26, 0.2738, 0.7935, 0.38, 0, 0.7479, 0.494, 0.9056, 0.1003],
  [30, 0.2846, 0.7662, 0.4, 0.0019, 0.7326, 0.4945, 0.8917, 0.0748],
  [35, 0.297, 0.7371, 0.4133, 0.0071, 0.7193, 0.4884, 0.8738, 0.0411],
  [40, 0.3128, 0.7078, 0.4267, 0.0171, 0.7113, 0.4767, 0.8553, 0.0096],
  [45, 0.3302, 0.6781, 0.44, 0.0323, 0.7071, 0.4612, 0.8366, -0.0166],
  [50, 0.347, 0.6481, 0.4533, 0.0527, 0.7052, 0.4429, 0.818, -0.0359],
  [55, 0.3614, 0.6182, 0.4667, 0.0775, 0.7044, 0.4223, 0.8, -0.0478],
  [60, 0.3712, 0.5891, 0.48, 0.1059, 0.7037, 0.3997, 0.7827, -0.0521],
  [65, 0.373, 0.5584, 0.5, 0.1398, 0.7016, 0.377, 0.7668, -0.0399],
  [70, 0.361, 0.5322, 0.52, 0.1758, 0.6982, 0.3521, 0.7517, -0.0177],
  [74, 0.3366, 0.5185, 0.5333, 0.2051, 0.6948, 0.3293, 0.7401, 0.006],
  [77, 0.3047, 0.5152, 0.54, 0.2274, 0.6917, 0.31, 0.7315, 0.0291],
  [79, 0.2743, 0.5187, 0.54, 0.2421, 0.6896, 0.2956, 0.7258, 0.0467],
  [80, 0.2515, 0.5223, 0.54, 0.2506, 0.6877, 0.2898, 0.7226, 0.0627],
  [81, 0.2292, 0.5286, 0.535, 0.2579, 0.6866, 0.2816, 0.7196, 0.0734],
  [82, 0.1855, 0.5386, 0.53, 0.2692, 0.6825, 0.2804, 0.7152, 0.1078],
];
const TWIST_CREASES = (() => {
  const list = [], uv = (x, y) => [(x + 1) / 2, (y + 1) / 2];
  const add4 = (x1, y1, x2, y2, type) => {
    for (let k = 0; k < 4; k++) {
      const [u1, v1] = uv(x1, y1), [u2, v2] = uv(x2, y2);
      list.push({ u1, v1, u2, v2, type });
      [x1, y1, x2, y2] = [-y1, x1, -y2, x2];
    }
  };
  add4(TWIST_H, 0, 0, TWIST_H, 'mountain');
  add4(TWIST_H, 0, TWIST_H, 1, 'valley');
  add4(0, TWIST_H, 0, 1, 'mountain');
  return list;
})();

function twistFaces(turn) {
  let k = 1;
  while (k < TWIST_PATH.length - 1 && TWIST_PATH[k][0] < turn) k++;
  const a = TWIST_PATH[k - 1], b = TWIST_PATH[k], w = (turn - a[0]) / (b[0] - a[0]);
  const q = a.map((v, i) => v + (b[i] - v) * w);
  const r = turn * Math.PI / 180, h = TWIST_H;
  // One quarter of the sheet; the other three follow by turning it
  const quarter = (V, A, B, Q) => {
    const back = (p) => v3(p.y, -p.x, p.z), on = (p) => v3(-p.y, p.x, p.z);
    const E = back(B), V2 = on(V);
    return [[V, E, Q], [V, Q, A], [V, A, B], [V, B, V2]];
  };
  const now = quarter(v3(h * Math.cos(r), -h * Math.sin(r), 0), v3(q[1], q[2], -q[3]), v3(q[4], q[5], -q[6]), v3(q[7], q[7], -q[8]));
  const flat = quarter(v3(h, 0, 0), v3(h, 1, 0), v3(0, 1, 0), v3(1, 1, 0));
  const uvOf = (p) => ({ u: (p.x + 1) / 2, v: (p.y + 1) / 2 });
  const spin = (p, n) => { for (; n > 0; n--) p = v3(-p.y, p.x, p.z); return p; };
  const faces = [{ pts: [0, 1, 2, 3].map(n => spin(now[0][0], n)), uvs: [0, 1, 2, 3].map(n => uvOf(spin(flat[0][0], n))), layer: 0 }];
  for (let n = 0; n < 4; n++) {
    now.forEach((tri, i) => faces.push({ pts: tri.map(p => spin(p, n)), uvs: flat[i].map(p => uvOf(spin(p, n))), layer: 0 }));
  }
  return faces;
}

const SQUARE_TWIST_TECHNIQUE = {
  id: 'tech-twist',
  category: 'technique',
  group: 'advanced',
  name: '스퀘어 트위스트',
  enName: 'Square Twist Tessellation',
  badge: '테셀레이션 기법',
  difficulty: '고급',
  summary: '가운데 사각형을 비틀면 사방으로 뻗은 4개의 주름이 바람개비처럼 함께 감기는 대표 테셀레이션 기법입니다. 종이접기 장미의 심지가 이렇게 만들어집니다.',
  symbol: '중앙 사각형 회전 + 4방향 평행 주름',
  usage: '기하학 테셀레이션, 조명 갓, 패턴 아트, 장미 베이스',
  defaultCamera: { yaw: 0.36, pitch: 0.7 },
  paper: SQUARE_SHEET,
  steps: [
    { label: '사각형과 주름 예비선', technique: '예비선', desc: '가운데 사각형과 사방으로 뻗은 주름 네 쌍의 선을 만듭니다. 살짝 비틀어 선을 살립니다.' },
    { label: '가운데 사각형 비틀기', technique: '스퀘어 트위스트', desc: '가운데 사각형을 돌리면 네 주름이 한꺼번에 접히면서 모서리들이 아래로 모입니다.' },
    { label: '감아서 조이기', technique: '트위스트 마감', desc: '끝까지 비틀면 네 주름이 사각형 둘레를 감아 장미 심지처럼 입체로 조여집니다.' },
  ],
  evaluate(stepIdx, t) {
    const e = easeInOutCubic(t);
    const turn = stepIdx === 0 ? 15 * Math.sin(Math.PI * e) : stepIdx === 1 ? 42 * e : 42 + 40 * e;
    const faces = twistFaces(Math.max(0, turn));
    // Keep the sheet centred while its corners drop
    const z = faces.flatMap(f => f.pts.map(p => p.z));
    const lift = -(Math.min(...z) + Math.max(...z)) / 2;
    for (const f of faces) f.pts = f.pts.map(p => v3(p.x, p.y, p.z + lift));
    return { faces, creases: TWIST_CREASES, guides: stepIdx < 2 ? creaseGuides(faces, TWIST_CREASES) : [] };
  },
};

// ============================================================================
// Pre-crease & reference grid
// ============================================================================
const PRECREASE_GRID_TECHNIQUE = {
  id: 'tech-precrease',
  category: 'technique',
  group: 'basic',
  name: '접었다 펴기 (기준선)',
  enName: 'Pre-crease & Reference Grid',
  badge: '기본 기법',
  difficulty: '입문',
  summary: '복잡한 작품을 접기 전에 종이를 접었다 다시 펴서 정확한 1/2·1/4·대각선 기준 주름(전개도 뼈대)을 새기는 필수 준비 기술입니다.',
  symbol: '양방향 화살표 (접었다 펴기)',
  usage: '모든 기본형, 4등분/8등분 박스 플리팅, 테셀레이션',
  defaultCamera: { yaw: 0.32, pitch: 0.44 },
  paper: { width: 2, height: 2, rotationDeg: 0 },
  steps: [
    { type: 'precrease', p1: [0, -1], p2: [0, 1], side: -1, label: '세로 1/2 기준선 새기기', technique: '접었다 펴기', desc: '오른쪽 절반을 접었다 펴서 정확한 세로 중심선을 만듭니다.' },
    { type: 'precrease', p1: [-1, 0], p2: [1, 0], side: 1, label: '가로 1/2 기준선 새기기', technique: '접었다 펴기', desc: '위쪽 절반을 접었다 펴서 십자 기준선을 완성합니다.' },
    { type: 'precrease', p1: [-1, -1], p2: [1, 1], side: -1, label: '대각선 45° 기준선 새기기', technique: '접었다 펴기', desc: '대각선을 접었다 펴서 중심 교차점과 45° 각도 기준을 확보합니다.' },
    { type: 'precrease', p1: [0.5, -1], p2: [0.5, 1], side: -1, label: '1/4 문접기 기준선 새기기', technique: '접었다 펴기', desc: '오른쪽 변을 중심선까지 접었다 펴서 4등분 격자 기준선을 완성합니다.' },
  ],
};

export const TECHNIQUE_LESSONS = {
  PRECREASE_GRID_TECHNIQUE,
  PRELIMINARY_BASE_TECHNIQUE,
  WATERBOMB_BASE_TECHNIQUE,
  SQUASH_FOLD_TECHNIQUE,
  PETAL_FOLD_TECHNIQUE,
  INSIDE_REVERSE_TECHNIQUE,
  OUTSIDE_REVERSE_TECHNIQUE,
  RABBIT_EAR_TECHNIQUE,
  CRIMP_FOLD_TECHNIQUE,
  SWIVEL_FOLD_TECHNIQUE,
  OPEN_SINK_TECHNIQUE,
  CLOSED_SINK_TECHNIQUE,
  POCKET_TUCK_TECHNIQUE,
  INFLATE_3D_TECHNIQUE,
  MIURA_ORI_TECHNIQUE,
  SQUARE_TWIST_TECHNIQUE,
};
