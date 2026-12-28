// ============================================================================
// kinematicModels.js — The Library: complete works, technique lessons, paper colours
// Works and lessons are lists of real folding steps for the planar engine. The two
// tessellations (Miura-ori, Square Twist) bring their own exact motion instead.
// ============================================================================

import { TECHNIQUE_LESSONS, KITE_CREASES, PETAL_LIFT } from './advancedTechniques.js';

// The legs of the bird base are made slim along these lines, first on one side, then on the other
const SLIM = Math.tan(Math.PI / 16);
const HINGE_Y = Math.SQRT1_2 * (Math.SQRT2 - 1);
const SLIM_LEGS = {
  type: 'multiFold',
  folds: [
    { p1: [0, -Math.SQRT1_2], p2: [SLIM, HINGE_Y], side: -1, foldType: 'valley', angleDeg: 180, layerScope: 'top', seedPoint: [0.3, 0.15, 0] },
    { p1: [0, -Math.SQRT1_2], p2: [-SLIM, HINGE_Y], side: 1, foldType: 'valley', angleDeg: 180, layerScope: 'top', seedPoint: [-0.3, 0.15, 0] },
  ],
};

// How far the tips of the heart's sheet lie from its middle
const HEART_TIP = 0.85 * Math.SQRT2;

const PAPER_CRANE_MODEL = {
  id: 'model-crane',
  category: 'model',
  name: '종이학 (학접기)',
  enName: 'Traditional Paper Crane',
  badge: '대표 완성작 · 17단계',
  difficulty: '고급',
  summary: '사각 주머니, 꽃잎 접기, 안쪽 뒤집어 접기까지 핵심 기술을 모두 쓰는 전통 종이학입니다. 모든 단계가 실제 종이로 접는 순서 그대로입니다.',
  defaultCamera: { yaw: 0.58, pitch: 0.34 },
  paper: { width: 2, height: 2, rotationDeg: 0 },
  steps: [
    { type: 'precrease', p1: [-1, -1], p2: [1, 1], side: -1, label: '대각선 예비선', technique: '접었다 펴기', desc: '한쪽 대각선을 앞으로 접었다 폅니다.' },
    { type: 'precrease', p1: [-1, 1], p2: [1, -1], side: -1, label: '반대쪽 대각선 예비선', technique: '접었다 펴기', desc: '반대쪽 대각선도 접었다 펴서 X자 선을 만듭니다.' },
    { type: 'precrease', foldDir: 'mountain', p1: [0, -1], p2: [0, 1], side: -1, label: '세로 산 접기 예비선', technique: '산 접기 예비선', desc: '세로 중심선은 뒤로 접었다 폅니다.' },
    { type: 'precrease', foldDir: 'mountain', p1: [-1, 0], p2: [1, 0], side: 1, label: '가로 산 접기 예비선', technique: '산 접기 예비선', desc: '가로 중심선도 뒤로 접었다 펴서 사각 주머니 준비를 마칩니다.' },
    { type: 'preliminaryBase', label: '사각 주머니 접기', technique: '사각 주머니', desc: '네 모서리를 한 점으로 모아 사각 주머니를 만듭니다. 열린 쪽이 아래입니다.' },
    { ...KITE_CREASES, label: '아이스크림 접기 예비선', technique: '접었다 펴기', desc: '앞쪽 한 겹의 양 변을 중심선에 맞춰 접었다 폅니다.' },
    { ...PETAL_LIFT, label: '앞면 꽃잎 접기', technique: '꽃잎 접기', desc: '아래 꼭짓점 한 겹을 위로 들어 올리며 양옆을 가운데로 모아 누릅니다.' },
    { type: 'flip', axis: 'y', label: '뒤집기', technique: '뒤집기', desc: '종이를 뒤집습니다.' },
    { ...PETAL_LIFT, label: '뒷면 꽃잎 접기 (학 기본형)', technique: '꽃잎 접기', desc: '뒷면도 똑같이 접으면 아래로 두 갈래가 갈라진 학 기본형이 됩니다.' },
    { ...SLIM_LEGS, label: '두 갈래 가늘게 접기', technique: '계곡 접기', desc: '아래 두 갈래의 바깥 변을 중심선에 맞춰 접어 목과 꼬리를 날씬하게 만듭니다.' },
    { type: 'flip', axis: 'y', label: '뒤집기', technique: '뒤집기', desc: '반대쪽도 접기 위해 다시 뒤집습니다.' },
    { ...SLIM_LEGS, label: '뒷면도 가늘게 접기', technique: '계곡 접기', desc: '뒷면의 두 갈래도 똑같이 가늘게 접습니다.' },
    { type: 'insideReverse', foldDir: 'valley', p1: [0, 0.12], p2: [0.3, 0.02], side: -1, angleDeg: 180, layerScope: 'all', seedPoint: [0.03, -0.4, 0], label: '목 세우기', technique: '안쪽 뒤집어 접기', desc: '한쪽 갈래를 몸통 사이로 뒤집어 넣어 비스듬히 위로 세웁니다.' },
    { type: 'insideReverse', foldDir: 'valley', p1: [0, 0.12], p2: [-0.3, 0.02], side: 1, angleDeg: 180, layerScope: 'all', seedPoint: [-0.03, -0.4, 0], label: '꼬리 세우기', technique: '안쪽 뒤집어 접기', desc: '다른 갈래도 똑같이 뒤집어 꼬리를 만듭니다.' },
    { type: 'insideReverse', foldDir: 'valley', p1: [0.6552, 0.5211], p2: [0.0784, 0.6865], side: -1, angleDeg: 180, layerScope: 'all', seedPoint: [0.4786, 0.7574, 0], label: '머리와 부리 접기', technique: '안쪽 뒤집어 접기', desc: '목 끝을 한 번 더 안쪽으로 뒤집어 머리와 부리를 만듭니다.' },
    { type: 'valley', p1: [-0.5, 0.45], p2: [0.5, 0.45], side: 1, angleDeg: 80, layerScope: 'top', seedPoint: [0.02, 1, 0], label: '앞날개 펼치기', technique: '날개 접기', desc: '앞쪽 날개를 앞으로 내려 접습니다.' },
    { type: 'mountain', p1: [-0.5, 0.45], p2: [0.5, 0.45], side: 1, angleDeg: 80, layerScope: 'bottom', seedPoint: [0.02, 1, 0], label: '뒷날개 펼치기 (완성!)', technique: '날개 접기', desc: '뒤쪽 날개도 뒤로 내려 접으면 종이학이 완성됩니다!' },
  ],
};

const PLANAR_LIBRARY = [
  // ---- Fundamental techniques ----
  {
    id: 'tech-valley',
    category: 'technique',
    name: '계곡 접기',
    enName: 'Valley Fold',
    badge: '기본 기법',
    difficulty: '입문',
    summary: '종이를 앞쪽(관찰자 방향)으로 V자 골짜기 모양이 되도록 접는 가장 기본적인 종이접기 기술입니다.',
    symbol: '파란색 파선 (- - -)',
    usage: '모든 종이접기의 출발점 (대각선 접기, 반 접기)',
    defaultCamera: { yaw: 0.35, pitch: 0.42 },
    paper: { width: 2, height: 2, rotationDeg: 0 },
    steps: [
      { type: 'valley', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 180, label: '세로 계곡 접기 (180°)', technique: '계곡 접기', desc: '오른쪽 절반을 앞쪽으로 들어 올려 왼쪽 절반 위로 완전히 접습니다.' },
      { type: 'valley', p1: [-1, 0], p2: [1, 0], side: 1, angleDeg: 180, label: '가로 계곡 접기 (180°)', technique: '계곡 접기', desc: '위쪽 절반을 다시 앞쪽으로 접어 4겹 정사각형을 만듭니다.' },
    ],
  },
  {
    id: 'tech-mountain',
    category: 'technique',
    name: '산 접기',
    enName: 'Mountain Fold',
    badge: '기본 기법',
    difficulty: '입문',
    summary: '종이를 뒤쪽(등 방향)으로 산등성이 모양이 되도록 꺾어 접는 기본 기술입니다. 모서리 정리와 입체 성형에 필수입니다.',
    symbol: '빨간색 일점쇄선 (- · -)',
    usage: '비행기 몸체, 외곽선 다듬기, 입체 각도 조절',
    defaultCamera: { yaw: 0.48, pitch: 0.38 },
    paper: { width: 2, height: 2, rotationDeg: 0 },
    steps: [
      // Corner first while the sheet is flat: a straight crease cannot run through the
      // 145° bend afterwards without tearing, but the tucked corner happily bends along.
      { type: 'mountain', p1: [-1, 0.3], p2: [0.2, 1], side: 1, angleDeg: 180, label: '위 모서리 뒤로 숨기기', technique: '산 접기', desc: '종이가 평평할 때 위 모서리를 뒤쪽으로 완전히 접어 깔끔한 실루엣을 만듭니다.' },
      { type: 'mountain', p1: [0, -1], p2: [0, 1], side: -1, angleDeg: 145, label: '세로 산 접기 (뒤로 접기)', technique: '산 접기', desc: '숨긴 모서리째 오른쪽 절반을 뒤쪽으로 꺾어 앞쪽에서 산등성이가 보이도록 접습니다.' },
    ],
  },
  {
    id: 'tech-blintz',
    category: 'technique',
    name: '방석 접기',
    enName: 'Blintz Fold',
    badge: '기본형 기법',
    difficulty: '초급',
    summary: '정사각형의 네 꼭짓점을 모두 중앙으로 모아 접어 면적이 절반인 새로운 정사각형을 만드는 전통 기법입니다.',
    symbol: '대각선 예비선 교차점(중심)으로 4회 계곡 접기',
    usage: '동서남북, 연꽃, 상자, 풍차, 별',
    defaultCamera: { yaw: 0.28, pitch: 0.46 },
    paper: { width: 2, height: 2, rotationDeg: 0 },
    steps: [
      { type: 'precrease', p1: [-1, -1], p2: [1, 1], side: -1, label: '대각선 예비선 1', technique: '접었다 펴기', desc: '중심점을 찾기 위해 첫 번째 대각선을 접었다 폅니다.' },
      { type: 'precrease', p1: [-1, 1], p2: [1, -1], side: -1, label: '대각선 예비선 2', technique: '접었다 펴기', desc: '반대쪽 대각선도 접었다 펴서 정확한 중심점을 표시합니다.' },
      { type: 'valley', p1: [0, 1], p2: [1, 0], side: 1, angleDeg: 180, label: '오른쪽 위 꼭짓점 중심 접기', technique: '방석 접기', desc: '첫 번째 꼭짓점을 중심으로 접어 올립니다.' },
      { type: 'valley', p1: [-1, 0], p2: [0, 1], side: 1, angleDeg: 180, label: '왼쪽 위 꼭짓점 중심 접기', technique: '방석 접기', desc: '두 번째 꼭짓점을 중심으로 접어 올립니다.' },
      { type: 'valley', p1: [-1, 0], p2: [0, -1], side: -1, angleDeg: 180, label: '왼쪽 아래 꼭짓점 중심 접기', technique: '방석 접기', desc: '세 번째 꼭짓점을 중심으로 접어 올립니다.' },
      { type: 'valley', p1: [0, -1], p2: [1, 0], side: -1, angleDeg: 180, label: '오른쪽 아래 꼭짓점 중심 접기', technique: '방석 접기', desc: '마지막 꼭짓점을 모아 완벽한 방석 접기를 완성합니다.' },
    ],
  },
  {
    id: 'tech-pleat',
    category: 'technique',
    name: '계단 접기',
    enName: 'Pleat Fold',
    badge: '복합 평행 기법',
    difficulty: '초급',
    summary: '계곡 접기와 산 접기를 나란히 한 쌍으로 적용해 지그재그 계단 형태의 주름을 만드는 기술입니다.',
    symbol: '파란 파선(계곡) + 빨간 일점쇄선(산) 평행 쌍',
    usage: '부채, 날개 깃털, 투구 챙, 아코디언 테셀레이션',
    defaultCamera: { yaw: 0.52, pitch: 0.44 },
    paper: { width: 2, height: 2, rotationDeg: 0 },
    steps: [
      { type: 'pleat', p1: [-0.45, -1], p2: [-0.45, 1], side: -1, offset: 0.28, angleDeg: 155, label: '1단 계단 접기 (계곡 + 산)', technique: '계단 접기', desc: '평행한 계곡 접기와 산 접기를 동시에 적용해 첫 번째 계단 주름을 만듭니다.' },
      { type: 'pleat', p1: [0.15, -1], p2: [0.15, 1], side: -1, offset: 0.28, angleDeg: 155, label: '2단 계단 접기 (아코디언)', technique: '계단 접기', desc: '두 번째 계단 주름을 추가해 입체적인 아코디언 주름 구조를 완성합니다.' },
    ],
  },

  // ---- Complete models ----
  {
    id: 'model-boat',
    category: 'model',
    name: '전통 종이배',
    enName: 'Traditional Paper Boat',
    badge: '완성작 · 12단계',
    difficulty: '초급',
    summary: '직사각형 종이(A4 비율)로 반 접기, 대칭 모서리 접기, 두 번의 3D 주머니 벌려 누르기, 양옆 잡아당겨 펼치기까지 완성하는 전통 종이배입니다.',
    defaultCamera: { yaw: 0.52, pitch: 0.36 },
    paper: { width: 1.68, height: 2.38, rotationDeg: 0 },
    steps: [
      { type: 'valley', p1: [-0.84, 0], p2: [0.84, 0], side: 1, angleDeg: 180, label: '가로 반 접기', technique: '계곡 접기', desc: 'A4 비율 직사각형 종이의 위쪽 절반을 아래로 반 접습니다.' },
      { type: 'precrease', p1: [0, -1.19], p2: [0, 0], side: 1, foldDir: 'valley', label: '세로 중심 예비선', technique: '접었다 펴기', desc: '좌우 대칭의 기준이 될 세로 중심선을 접었다 폅니다.' },
      {
        type: 'multiFold',
        label: '양쪽 위 모서리 중심선 접기',
        technique: '대칭 계곡 접기',
        desc: '위쪽 좌우 모서리를 중심선에 맞춰 삼각형으로 접어 모자 윗부분을 만듭니다.',
        folds: [
          { p1: [0, 0], p2: [-0.84, -0.84], side: -1, foldType: 'valley', angleDeg: 180 },
          { p1: [0, 0], p2: [0.84, -0.84], side: 1, foldType: 'valley', angleDeg: 180 },
        ],
      },
      { type: 'valley', p1: [-0.84, -0.84], p2: [0.84, -0.84], side: -1, angleDeg: 180, layerScope: 'top', label: '앞쪽 아래 테두리 올리기', technique: '단일 겹 접기', desc: '아래쪽 앞면 1겹 테두리를 삼각형 밑변 위로 접어 올립니다.' },
      {
        type: 'multiFold',
        label: '앞 테두리 모서리 뒤로 감싸기',
        technique: '산 접기',
        desc: '삼각형 밖으로 나온 앞 테두리의 양쪽 모서리를 뒤로 넘겨 접습니다.',
        folds: [
          { p1: [0, 0], p2: [-0.84, -0.84], side: -1, foldType: 'mountain', angleDeg: 180, layerScope: 'top', seedPoint: [-0.8, -0.6, 0] },
          { p1: [0, 0], p2: [0.84, -0.84], side: 1, foldType: 'mountain', angleDeg: 180, layerScope: 'top', seedPoint: [0.8, -0.6, 0] },
        ],
      },
      { type: 'mountain', p1: [-0.84, -0.84], p2: [0.84, -0.84], side: -1, angleDeg: 180, layerScope: 'bottom', label: '뒤쪽 아래 테두리 올리기 (모자)', technique: '단일 겹 산 접기', desc: '아래쪽 뒷면 테두리를 뒤로 접어 올려 삼각 모자 모양을 완성합니다.' },
      {
        type: 'multiFold',
        label: '뒤 테두리 모서리 앞으로 감싸기',
        technique: '계곡 접기',
        desc: '뒤 테두리의 모서리도 앞으로 넘겨 접으면 모자가 풀리지 않게 잠깁니다.',
        folds: [
          { p1: [0, 0], p2: [-0.84, -0.84], side: -1, foldType: 'valley', angleDeg: 180, layerScope: 'bottom', seedPoint: [-0.8, -0.6, 0] },
          { p1: [0, 0], p2: [0.84, -0.84], side: 1, foldType: 'valley', angleDeg: 180, layerScope: 'bottom', seedPoint: [0.8, -0.6, 0] },
        ],
      },
      { type: 'pocketOpen', label: '모자 주머니 벌려 마름모로 접기', technique: '주머니 벌려 누르기', desc: '삼각 모자 밑을 벌리며 양옆을 가운데로 모아 납작한 마름모로 재구성합니다.' },
      { type: 'valley', p1: [-1.008, -0.594], p2: [1.008, -0.594], side: -1, angleDeg: 180, layerScope: 'frontHalf', label: '앞면 아래 꼭짓점 위로 접기', technique: '절반 겹 계곡 접기', desc: '마름모 앞쪽 절반 겹의 아래 꼭짓점을 위쪽 꼭짓점까지 올려 접습니다.' },
      { type: 'mountain', p1: [-1.008, -0.594], p2: [1.008, -0.594], side: -1, angleDeg: 180, layerScope: 'backHalf', label: '뒷면 아래 꼭짓점 위로 접기', technique: '절반 겹 산 접기', desc: '마름모 뒤쪽 절반 겹도 뒤로 올려 작은 삼각 모자를 만듭니다.' },
      { type: 'pocketOpen', label: '작은 모자 벌려 마름모로 접기', technique: '주머니 벌려 누르기', desc: '작은 모자 밑을 한 번 더 벌려 눌러 작은 마름모 기본형을 만듭니다.' },
      { type: 'shape3d', mode: 'boatHull', label: '양옆 잡아당겨 종이배 펼치기', technique: '3D 배 펼치기', desc: '앞뒤 날개 사이에 있는 두 끝을 잡고 바깥으로 천천히 당기면, 가운데 돛이 선 종이배가 펼쳐집니다!' },
    ],
  },
  {
    id: 'model-fortune',
    category: 'model',
    name: '동서남북 (종이 점치기)',
    enName: 'Paper Fortune Teller',
    badge: '완성작 · 12단계',
    difficulty: '입문',
    summary: '네 꼭짓점을 가운데로 모으고, 뒤집어서 한 번 더 모은 다음 네 주머니에 손가락을 넣어 세우는 놀이 종이접기입니다. 가로세로로 번갈아 벌리며 점을 쳐 보세요.',
    defaultCamera: { yaw: 0.26, pitch: -0.5 },
    paper: { width: 2, height: 2, rotationDeg: 0 },
    steps: [
      { type: 'flip', axis: 'y', label: '흰 면이 위로 오게 놓기', technique: '뒤집기', desc: '흰 면이 위로 오게 놓습니다. 그래야 다 접었을 때 색깔 면이 겉으로 나옵니다.' },
      { type: 'precrease', p1: [-1, -1], p2: [1, 1], side: -1, label: '대각선 예비선', technique: '접었다 펴기', desc: '한쪽 대각선을 앞으로 접었다 폅니다.' },
      { type: 'precrease', p1: [-1, 1], p2: [1, -1], side: -1, label: '반대쪽 대각선 예비선', technique: '접었다 펴기', desc: '반대쪽 대각선도 접었다 펴면 두 선이 만나는 곳이 종이의 한가운데입니다.' },
      {
        type: 'multiFold',
        label: '네 꼭짓점 가운데로 모으기',
        technique: '방석 접기',
        desc: '네 꼭짓점을 모두 한가운데로 접습니다. 이제 색깔 면이 보입니다.',
        folds: [
          { p1: [0, 1], p2: [1, 0], side: 1, foldType: 'valley', angleDeg: 180 },
          { p1: [-1, 0], p2: [0, 1], side: 1, foldType: 'valley', angleDeg: 180 },
          { p1: [-1, 0], p2: [0, -1], side: -1, foldType: 'valley', angleDeg: 180 },
          { p1: [0, -1], p2: [1, 0], side: -1, foldType: 'valley', angleDeg: 180 },
        ],
      },
      { type: 'flip', axis: 'y', label: '종이 뒤집기', technique: '뒤집기', desc: '접은 쪽이 바닥으로 가게 종이를 뒤집습니다.' },
      {
        type: 'multiFold',
        label: '네 꼭짓점 한 번 더 모으기',
        technique: '방석 접기',
        desc: '새로 생긴 네 꼭짓점도 똑같이 한가운데로 모아 접습니다.',
        folds: [
          { p1: [0.5, -1], p2: [0.5, 1], side: -1, foldType: 'valley', angleDeg: 180 },
          { p1: [-1, 0.5], p2: [1, 0.5], side: 1, foldType: 'valley', angleDeg: 180 },
          { p1: [-0.5, -1], p2: [-0.5, 1], side: 1, foldType: 'valley', angleDeg: 180 },
          { p1: [-1, -0.5], p2: [1, -0.5], side: -1, foldType: 'valley', angleDeg: 180 },
        ],
      },
      { type: 'precrease', p1: [0, -0.5], p2: [0, 0.5], side: -1, label: '세로로 반 접었다 펴기', technique: '접었다 펴기', desc: '세로로 반을 접었다 펴서 벌어질 자리를 부드럽게 만듭니다.' },
      { type: 'precrease', p1: [-0.5, 0], p2: [0.5, 0], side: 1, label: '가로로 반 접었다 펴기', technique: '접었다 펴기', desc: '가로로도 반을 접었다 폅니다.' },
      { type: 'shape3d', mode: 'pockets', label: '네 주머니 벌려 세우기 (완성!)', technique: '주머니 벌리기', desc: '바닥 쪽 네 주머니에 손가락을 넣고 네 귀퉁이를 위로 모으면 동서남북이 섭니다!' },
      { type: 'shape3d', mode: 'pockets', open: [0.74, 0.06], label: '가로로 벌리기', technique: '가지고 놀기', desc: '양손을 옆으로 벌리면 입이 가로로 벌어집니다.' },
      { type: 'shape3d', mode: 'pockets', open: [0.06, 0.74], label: '세로로 벌리기', technique: '가지고 놀기', desc: '이번에는 세로로 벌립니다. 부른 수만큼 번갈아 벌리고 안쪽에 적어 둔 말을 읽습니다.' },
      { type: 'shape3d', mode: 'pockets', open: [0.1, 0.1], label: '다시 오므리기', technique: '가지고 놀기', desc: '입을 오므려 다음 차례를 준비합니다.' },
    ],
  },
  {
    id: 'model-fan',
    category: 'model',
    name: '부채 (병풍 접기)',
    enName: 'Paper Fan',
    badge: '완성작 · 10단계',
    difficulty: '입문',
    summary: '같은 너비로 앞으로 한 칸, 뒤로 한 칸 번갈아 접는 병풍 접기입니다. 다 접은 종이를 당기면 아코디언처럼 늘어나고, 세우면 병풍, 한쪽 끝을 모아 쥐면 부채가 됩니다.',
    defaultCamera: { yaw: 0.26, pitch: -0.5 },
    paper: { width: 2, height: 2, rotationDeg: 0 },
    steps: [
      { type: 'valley', p1: [-1, -0.75], p2: [1, -0.75], side: -1, angleDeg: 180, label: '앞으로 한 칸 접기', technique: '병풍 접기', desc: '아래쪽 가장자리를 8분의 1만큼 앞으로 접어 올립니다. 이 너비가 부챗살의 너비가 됩니다.' },
      { type: 'mountain', p1: [-1, -0.5], p2: [1, -0.5], side: -1, angleDeg: 180, label: '뒤로 한 칸 접기', technique: '병풍 접기', desc: '접은 칸을 같은 너비로 이번에는 뒤로 넘겨 접습니다.' },
      { type: 'valley', p1: [-1, -0.25], p2: [1, -0.25], side: -1, angleDeg: 180, label: '다시 앞으로 접기', technique: '병풍 접기', desc: '앞으로 한 번, 뒤로 한 번. 늘 같은 너비로 번갈아 접습니다.' },
      { type: 'mountain', p1: [-1, 0], p2: [1, 0], side: -1, angleDeg: 180, label: '다시 뒤로 접기 (절반)', technique: '병풍 접기', desc: '여기까지 접으면 종이의 절반입니다. 모서리를 가지런히 맞춥니다.' },
      { type: 'valley', p1: [-1, 0.25], p2: [1, 0.25], side: -1, angleDeg: 180, label: '다섯 번째 칸 앞으로', technique: '병풍 접기', desc: '접은 묶음을 통째로 쥐고 앞으로 접습니다.' },
      { type: 'mountain', p1: [-1, 0.5], p2: [1, 0.5], side: -1, angleDeg: 180, label: '여섯 번째 칸 뒤로', technique: '병풍 접기', desc: '한 번 더 뒤로 접습니다.' },
      { type: 'valley', p1: [-1, 0.75], p2: [1, 0.75], side: -1, angleDeg: 180, label: '마지막 칸 앞으로', technique: '병풍 접기', desc: '마지막 칸까지 접으면 여덟 겹의 긴 띠가 됩니다. 꾹 눌러 주름을 세웁니다.' },
      { type: 'shape3d', mode: 'pleats', as: 'ridges', label: '당겨서 주름 펼치기', technique: '주름 펼치기', desc: '양 끝을 잡고 당기면 주름이 아코디언처럼 고르게 벌어집니다.' },
      { type: 'shape3d', mode: 'pleats', as: 'screen', label: '세우면 병풍', technique: '주름 펼치기', desc: '벌어진 주름을 세워 놓으면 작은 병풍이 됩니다.' },
      { type: 'shape3d', mode: 'pleats', as: 'fan', label: '부채 펼치기 (완성!)', technique: '주름 펼치기', desc: '한쪽 끝을 모아 쥐면 반대쪽이 활짝 벌어져 부채가 됩니다!' },
    ],
  },
  {
    id: 'model-airplane',
    category: 'model',
    name: '종이비행기 (다트형)',
    enName: 'Classic Dart Airplane',
    badge: '완성작 · 7단계',
    difficulty: '입문',
    summary: '정확한 각이등분 계곡 접기와 중심 산 접기, 그리고 3D 날개 펼치기로 완성되는 클래식 다트 종이비행기입니다.',
    defaultCamera: { yaw: 0.62, pitch: 0.42 },
    paper: { width: 1.72, height: 2.25, rotationDeg: 0 },
    steps: [
      { type: 'precrease', p1: [0, -1.2], p2: [0, 1.2], side: -1, label: '세로 중심선 예비 접기', technique: '접었다 펴기', desc: '비행기의 좌우 대칭 기준이 되는 세로 중심선을 접었다 폅니다.' },
      { type: 'valley', p1: [0, 1.125], p2: [0.86, 0.265], side: 1, angleDeg: 180, label: '오른쪽 앞 모서리 접기', technique: '계곡 접기', desc: '오른쪽 위 모서리를 세로 중심선에 맞춰 삼각형으로 접습니다.' },
      { type: 'valley', p1: [0, 1.125], p2: [-0.86, 0.265], side: -1, angleDeg: 180, label: '왼쪽 앞 모서리 접기', technique: '계곡 접기', desc: '왼쪽 위 모서리도 대칭으로 접어 뾰족한 기수를 만듭니다.' },
      { type: 'valley', p1: [0, 1.125], p2: [0.86, -0.95], side: 1, angleDeg: 180, label: '오른쪽 기수 날렵하게 접기', technique: '계곡 접기', desc: '오른쪽 빗변을 중심선으로 한 번 더 모아 공기저항을 줄입니다.' },
      { type: 'valley', p1: [0, 1.125], p2: [-0.86, -0.95], side: -1, angleDeg: 180, label: '왼쪽 기수 날렵하게 접기', technique: '계곡 접기', desc: '왼쪽 빗변도 동일하게 모아 날렵한 다트 형상을 완성합니다.' },
      {
        type: 'multiFold',
        label: '동체 중심선 산 접기',
        technique: '산 접기',
        desc: '중심선을 따라 양쪽을 뒤로 모아 비행기 동체(손잡이)를 세웁니다.',
        folds: [
          { p1: [0, -1.2], p2: [0, 1.2], side: -1, foldType: 'mountain', angleDeg: 84 },
          { p1: [0, -1.2], p2: [0, 1.2], side: 1, foldType: 'mountain', angleDeg: 84 },
        ],
      },
      {
        type: 'multiFold',
        label: '양쪽 주익(날개) 펼치기',
        technique: '대칭 날개 접기',
        desc: '동체에서 양쪽 날개를 바깥으로 펼쳐 입체 비행 자세를 완성합니다!',
        folds: [
          { p1: [0.02, -1.2, -0.22], p2: [0.02, 1.2, -0.22], planeNormal: [0, 0, -1], side: 1, xFilter: 'pos', foldType: 'valley', rawAngleDeg: -82 },
          { p1: [-0.02, -1.2, -0.22], p2: [-0.02, 1.2, -0.22], planeNormal: [0, 0, -1], side: 1, xFilter: 'neg', foldType: 'valley', rawAngleDeg: 82 },
        ],
      },
    ],
  },
  {
    id: 'model-cup',
    category: 'model',
    name: '종이컵',
    enName: 'Origami Drinking Cup',
    badge: '완성작 · 5단계',
    difficulty: '입문',
    summary: '정확한 기하학적 67.5° 분할로 수평 입구를 만들고 앞뒤 덮개를 접어 실제로 물도 담을 수 있는 전통 종이컵입니다.',
    defaultCamera: { yaw: 0.35, pitch: 0.38 },
    paper: { width: 1.7, height: 1.7, rotationDeg: 45 },
    steps: [
      { type: 'valley', p1: [-1.3, 0], p2: [1.3, 0], side: -1, angleDeg: 180, label: '삼각 반 접기', technique: '계곡 접기', desc: '마름모 아래 꼭짓점을 위 꼭짓점으로 올려 큰 이등변삼각형을 만듭니다.' },
      { type: 'valley', p1: [0.2063, 0], p2: [0.4979, 0.7042], side: -1, angleDeg: 180, label: '오른쪽 꼭짓점 수평선 접기', technique: '계곡 접기', desc: '오른쪽 꼭짓점을 왼쪽 빗변에 닿도록 접어 수평 컵 입구 선을 만듭니다.' },
      { type: 'valley', p1: [-0.2063, 0], p2: [-0.4979, 0.7042], side: 1, angleDeg: 180, label: '왼쪽 꼭짓점 교차 접기', technique: '계곡 접기', desc: '왼쪽 꼭짓점도 반대쪽 빗변 끝으로 교차해 튼튼하게 감쌉니다.' },
      { type: 'valley', p1: [-1, 0.7042], p2: [1, 0.7042], side: 1, angleDeg: 180, layerScope: 'top', label: '앞쪽 삼각 덮개 내리기', technique: '계곡 접기', desc: '위쪽 두 겹 중 앞면 한 겹을 앞으로 접어 내려 컵 옆면을 잠급니다.' },
      { type: 'mountain', p1: [-1, 0.7042], p2: [1, 0.7042], side: 1, angleDeg: 180, layerScope: 'bottom', label: '뒤쪽 삼각 덮개 넘기기', technique: '산 접기', desc: '남은 뒷면 한 겹을 뒤쪽으로 산 접기하여 깔끔한 컵 입구를 완성합니다!' },
    ],
  },
  {
    id: 'model-kabuto',
    category: 'model',
    name: '종이 투구 (모자)',
    enName: 'Samurai Helmet (Kabuto)',
    badge: '완성작 · 6단계',
    difficulty: '초급',
    summary: '삼각 접기, 양쪽 뿔 접기, 계단식 챙 접기를 조합해 위풍당당한 전통 종이 투구를 완성합니다.',
    defaultCamera: { yaw: 0.32, pitch: 0.36 },
    paper: { width: 1.72, height: 1.72, rotationDeg: 45 },
    steps: [
      { type: 'valley', p1: [-1.3, 0], p2: [1.3, 0], side: 1, angleDeg: 180, label: '아래로 삼각 접기', technique: '계곡 접기', desc: '위 꼭짓점을 아래 꼭짓점으로 내려 역삼각형을 만듭니다.' },
      {
        type: 'multiFold',
        label: '양쪽 날개 아래로 모으기',
        technique: '대칭 계곡 접기',
        desc: '좌우 모서리를 아래쪽 꼭짓점에 맞춰 대칭으로 내려 마름모를 만듭니다.',
        folds: [
          { p1: [0, 0], p2: [0.608, -0.608], side: 1, foldType: 'valley', angleDeg: 180 },
          { p1: [0, 0], p2: [-0.608, -0.608], side: -1, foldType: 'valley', angleDeg: 180 },
        ],
      },
      { type: 'valley', p1: [-0.8, -0.608], p2: [0.8, -0.608], side: -1, angleDeg: 180, layerScope: 'top', label: '앞쪽 양 날개 위로 올리기', technique: '계곡 접기', desc: '앞면 아래 두 갈래 날개를 위로 접어 올려 뿔을 만들 준비를 합니다.' },
      {
        type: 'multiFold',
        label: '양쪽 투구 뿔 사선 접기',
        technique: '대칭 뿔 접기',
        desc: '위로 올린 양 날개를 바깥쪽 사선으로 펼쳐 위풍당당한 투구 뿔을 세웁니다.',
        folds: [
          // Creases start exactly at the flap's bottom point, so they never cut into the hinge below
          { p1: [0, -0.608], p2: [0.55, -0.18], side: 1, xFilter: 'pos', foldType: 'valley', angleDeg: 180, layerScope: 'top' },
          { p1: [0, -0.608], p2: [-0.55, -0.18], side: -1, xFilter: 'neg', foldType: 'valley', angleDeg: 180, layerScope: 'top' },
        ],
      },
      { type: 'valley', p1: [-0.8, -0.85], p2: [0.8, -0.85], side: -1, angleDeg: 180, layerScope: 'top', label: '앞쪽 챙 접어 올리기', technique: '계곡 접기', desc: '아래쪽 앞 겹을 위로 접어 투구 이마 장식 챙을 만듭니다.' },
      { type: 'mountain', p1: [-0.8, -0.62], p2: [0.8, -0.62], side: -1, angleDeg: 180, layerScope: 'bottom', label: '뒤쪽 모서리 뒤로 정리', technique: '산 접기', desc: '남은 뒷면 아래 꼭짓점을 뒤로 산 접기하여 종이 투구를 완성합니다!' },
    ],
  },
  {
    id: 'model-heart',
    category: 'model',
    name: '종이 하트',
    enName: 'Origami Heart',
    badge: '완성작 · 8단계',
    difficulty: '초급',
    summary: '위아래 꼭짓점을 접고 양옆을 가운데로 올리면 가운데가 쏙 들어간 하트가 나옵니다. 뾰족한 네 끝만 뒤로 넘기면 둥근 하트 완성!',
    defaultCamera: { yaw: 0.25, pitch: 0.34 },
    paper: { width: 1.7, height: 1.7, rotationDeg: 45 },
    steps: [
      { type: 'flip', axis: 'y', label: '흰 면이 위로 오게 놓기', technique: '뒤집기', desc: '흰 면이 위로 오게 놓습니다. 그래야 다 접었을 때 색깔 면이 겉으로 나옵니다.' },
      { type: 'precrease', p1: [0, -1.3], p2: [0, 1.3], side: -1, label: '세로로 반 접었다 펴기', technique: '접었다 펴기', desc: '왼쪽과 오른쪽 꼭짓점을 맞춰 접었다 펴서 세로 중심선을 만듭니다.' },
      { type: 'precrease', p1: [-1.3, 0], p2: [1.3, 0], side: 1, label: '가로로 반 접었다 펴기', technique: '접었다 펴기', desc: '위와 아래 꼭짓점을 맞춰 접었다 펴면 두 선이 만나는 곳이 가운데 점입니다.' },
      { type: 'valley', p1: [-1.3, HEART_TIP / 2], p2: [1.3, HEART_TIP / 2], side: 1, angleDeg: 180, label: '위 꼭짓점을 가운데로 접기', technique: '계곡 접기', desc: '위쪽 꼭짓점을 두 선이 만나는 가운데 점까지 내려 접습니다.' },
      { type: 'valley', p1: [-1.3, -HEART_TIP / 4], p2: [1.3, -HEART_TIP / 4], side: -1, angleDeg: 180, label: '아래 꼭짓점을 윗변까지 접기', technique: '계곡 접기', desc: '아래쪽 꼭짓점을 방금 생긴 윗변에 닿도록 올려 접습니다.' },
      { type: 'valley', p1: [0, -HEART_TIP / 4], p2: [HEART_TIP * 0.7, HEART_TIP * 0.45], side: -1, angleDeg: 180, label: '오른쪽을 중심선으로 올리기', technique: '계곡 접기', desc: '아랫변의 오른쪽 절반을 세로 중심선에 맞춰 올려 접으면 하트의 한쪽 봉우리가 생깁니다.' },
      { type: 'valley', p1: [0, -HEART_TIP / 4], p2: [-HEART_TIP * 0.7, HEART_TIP * 0.45], side: 1, angleDeg: 180, label: '왼쪽도 똑같이 올리기', technique: '계곡 접기', desc: '왼쪽 절반도 중심선에 맞춰 올려 접으면 가운데가 들어간 하트 모양이 됩니다.' },
      {
        type: 'multiFold',
        label: '뾰족한 네 끝 뒤로 넘기기 (완성!)',
        technique: '산 접기 마감',
        desc: '두 봉우리의 끝과 양옆 끝을 뒤로 조금씩 접으면 둥근 하트가 완성됩니다!',
        folds: [
          { p1: [HEART_TIP * 0.1, HEART_TIP * 0.65], p2: [HEART_TIP * 0.4, HEART_TIP * 0.65], side: 1, xFilter: 'pos', foldType: 'mountain', angleDeg: 180 },
          { p1: [-HEART_TIP * 0.4, HEART_TIP * 0.65], p2: [-HEART_TIP * 0.1, HEART_TIP * 0.65], side: 1, xFilter: 'neg', foldType: 'mountain', angleDeg: 180 },
          { p1: [HEART_TIP * 0.525, HEART_TIP * 0.2], p2: [HEART_TIP * 0.525, HEART_TIP * 0.55], side: -1, foldType: 'mountain', angleDeg: 180 },
          { p1: [-HEART_TIP * 0.525, HEART_TIP * 0.2], p2: [-HEART_TIP * 0.525, HEART_TIP * 0.55], side: 1, foldType: 'mountain', angleDeg: 180 },
        ],
      },
    ],
  },
];

for (const m of PLANAR_LIBRARY) {
  if (m.category === 'technique') m.group = 'basic';
}

export const ORIGAMI_CATALOG = [
  PAPER_CRANE_MODEL,
  ...PLANAR_LIBRARY.filter(m => m.category === 'model'),

  // Fundamental folds
  ...PLANAR_LIBRARY.filter(m => m.category === 'technique'),
  TECHNIQUE_LESSONS.PRECREASE_GRID_TECHNIQUE,

  // Bases, squash, petal and reverse folds
  TECHNIQUE_LESSONS.PRELIMINARY_BASE_TECHNIQUE,
  TECHNIQUE_LESSONS.WATERBOMB_BASE_TECHNIQUE,
  TECHNIQUE_LESSONS.SQUASH_FOLD_TECHNIQUE,
  TECHNIQUE_LESSONS.PETAL_FOLD_TECHNIQUE,
  TECHNIQUE_LESSONS.INSIDE_REVERSE_TECHNIQUE,
  TECHNIQUE_LESSONS.OUTSIDE_REVERSE_TECHNIQUE,
  TECHNIQUE_LESSONS.RABBIT_EAR_TECHNIQUE,
  TECHNIQUE_LESSONS.CRIMP_FOLD_TECHNIQUE,

  // Sinks, locks, volume and tessellations
  TECHNIQUE_LESSONS.SWIVEL_FOLD_TECHNIQUE,
  TECHNIQUE_LESSONS.OPEN_SINK_TECHNIQUE,
  TECHNIQUE_LESSONS.CLOSED_SINK_TECHNIQUE,
  TECHNIQUE_LESSONS.POCKET_TUCK_TECHNIQUE,
  TECHNIQUE_LESSONS.INFLATE_3D_TECHNIQUE,
  TECHNIQUE_LESSONS.MIURA_ORI_TECHNIQUE,
  TECHNIQUE_LESSONS.SQUARE_TWIST_TECHNIQUE,
];

export const PAPER_PRESETS = [
  { id: 'vermilion', name: '홍지 (Vermilion)', front: '#cf4436', back: '#f7f1e3' },
  { id: 'celadon',   name: '청자 (Celadon)',   front: '#4a8c7e', back: '#f5f2ea' },
  { id: 'indigo',    name: '남색 (Indigo)',    front: '#2f4e85', back: '#f3efe6' },
  { id: 'sakura',    name: '벚꽃 (Sakura)',    front: '#e07b94', back: '#fcf7f4' },
  { id: 'ochre',     name: '황금 (Ochre)',     front: '#d19224', back: '#fbf6e8' },
  { id: 'kraft',     name: '크라프트 (Kraft)', front: '#b37d4e', back: '#e8d7be' },
];
