/**
 * Koleksi Aset Animasi Lottie (Bodymovin v5.7.4) — SIIRS RSUD Dr. M. Soewandhie
 * Disematkan secara lokal agar 100% aman terhadap CSP, bebas latensi CDN, dan siap mode offline.
 */

function kf(t, s, e, o = { x: [0.42], y: [0] }, i = { x: [0.58], y: [1] }) {
  const frame = { t, s };
  if (e !== undefined) {
    frame.e = e;
    frame.o = o;
    frame.i = i;
  }
  return frame;
}

function baseAnim(name, op, layers, size = 100) {
  return {
    v: '5.7.4',
    fr: 30,
    ip: 0,
    op,
    w: size,
    h: size,
    nm: name,
    ddd: 0,
    assets: [],
    layers
  };
}

function shapeLayer(ind, nm, shapes, ks, op = 60, ip = 0) {
  return {
    ddd: 0,
    ind,
    ty: 4,
    nm,
    sr: 1,
    ks: {
      o: { a: 0, k: 100 },
      r: { a: 0, k: 0 },
      p: { a: 0, k: [50, 50, 0] },
      a: { a: 0, k: [0, 0, 0] },
      s: { a: 0, k: [100, 100, 100] },
      ...ks
    },
    ao: 0,
    shapes,
    ip,
    op,
    st: 0,
    bm: 0
  };
}

function stroke(color, width = 4, lineCap = 2, lineJoin = 2) {
  return {
    ty: 'st',
    c: { a: 0, k: [...color, 1] },
    o: { a: 0, k: 100 },
    w: { a: 0, k: width },
    lc: lineCap,
    lj: lineJoin,
    nm: 'Stroke'
  };
}

function fill(color, opacity = 100) {
  return {
    ty: 'fl',
    c: { a: 0, k: [...color, 1] },
    o: { a: 0, k: opacity },
    r: 1,
    nm: 'Fill'
  };
}

function tr(pos = [0, 0], scale = [100, 100], rot = 0, opacity = 100) {
  return {
    ty: 'tr',
    p: { a: 0, k: pos },
    a: { a: 0, k: [0, 0] },
    s: { a: 0, k: scale },
    r: { a: 0, k: rot },
    o: { a: 0, k: opacity }
  };
}

function circleGroup(nm, d, shapesExtra = []) {
  return {
    ty: 'gr',
    nm,
    it: [
      { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [d, d] }, nm: 'Ellipse' },
      ...shapesExtra,
      tr()
    ]
  };
}

function rectGroup(nm, w, h, r, pos, shapesExtra = []) {
  return {
    ty: 'gr',
    nm,
    it: [
      { ty: 'rc', p: { a: 0, k: pos }, s: { a: 0, k: [w, h] }, r: { a: 0, k: r }, nm: 'Rect' },
      ...shapesExtra,
      tr()
    ]
  };
}

function pathGroup(nm, vertices, closed, shapesExtra = []) {
  const zeroTangents = vertices.map(() => [0, 0]);
  return {
    ty: 'gr',
    nm,
    it: [
      {
        ty: 'sh',
        nm: 'Path',
        ks: {
          a: 0,
          k: { i: zeroTangents, o: zeroTangents, v: vertices, c: closed }
        }
      },
      ...shapesExtra,
      tr()
    ]
  };
}

// 1. Medical Pulse / ECG Telemetry (Cathlab, ICU/ICCU, Portal Hero)
const medicalPulse = baseAnim('MedicalPulse', 60, [
  shapeLayer(1, 'OuterRing', [
    circleGroup('Ring', 74, [stroke([0.13, 0.83, 0.93], 2.5)])
  ], {
    s: { a: 1, k: [kf(0, [75, 75, 100], [116, 116, 100]), kf(45, [116, 116, 100]), kf(60, [116, 116, 100])] },
    o: { a: 1, k: [kf(0, [65], [0]), kf(45, [0]), kf(60, [0])] }
  }),
  shapeLayer(2, 'BaseDisc', [
    circleGroup('Disc', 66, [fill([0.04, 0.56, 0.7], 22), stroke([0.22, 0.74, 0.97], 2.5)]),
    pathGroup('ECGTrack', [[-26, 2], [-14, 2], [-9, -6], [-4, 14], [3, -20], [10, 12], [15, 2], [26, 2]], false, [stroke([0.22, 0.74, 0.97], 2.5)])
  ], {}),
  shapeLayer(3, 'ECGLine', [
    {
      ty: 'gr',
      nm: 'ECG',
      it: [
        {
          ty: 'sh',
          nm: 'Wave',
          ks: {
            a: 0,
            k: {
              c: false,
              v: [[-26, 2], [-14, 2], [-9, -6], [-4, 14], [3, -20], [10, 12], [15, 2], [26, 2]],
              i: [[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0]],
              o: [[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0],[0,0]]
            }
          }
        },
        {
          ty: 'tm',
          nm: 'Trim',
          s: { a: 1, k: [kf(0, [0], [0]), kf(30, [0], [100]), kf(55, [100]), kf(60, [100])] },
          e: { a: 1, k: [kf(0, [0], [100]), kf(30, [100], [100]), kf(60, [100])] },
          o: { a: 0, k: 0 },
          m: 1
        },
        stroke([0.22, 0.95, 0.98], 4.5),
        tr()
      ]
    }
  ], {})
]);

// 2. Hospital Bed & Live Occupancy Beacon (Dashboard & Ward HUD)
const hospitalBed = baseAnim('HospitalBed', 60, [
  shapeLayer(1, 'BeaconPulse', [
    circleGroup('Pulse', 24, [fill([0.06, 0.73, 0.51], 80)])
  ], {
    p: { a: 0, k: [76, 24, 0] },
    s: { a: 1, k: [kf(0, [50, 50, 100], [140, 140, 100]), kf(45, [140, 140, 100]), kf(60, [50, 50, 100])] },
    o: { a: 1, k: [kf(0, [85], [0]), kf(45, [0]), kf(60, [0])] }
  }),
  shapeLayer(2, 'BeaconDot', [
    circleGroup('Dot', 12, [fill([0.2, 0.88, 0.62], 100)])
  ], {
    p: { a: 0, k: [76, 24, 0] }
  }),
  shapeLayer(3, 'BedFrame', [
    rectGroup('Mattress', 56, 16, 4, [0, 8], [fill([0.23, 0.51, 0.96], 30), stroke([0.58, 0.77, 0.99], 3.5)]),
    rectGroup('Pillow', 16, 9, 4, [-16, -3], [fill([0.98, 0.8, 0.08], 90)]),
    pathGroup('Legs', [[-28, -12], [-28, 24]], false, [stroke([0.93, 0.96, 1], 4)]),
    pathGroup('Foot', [[28, 2], [28, 24]], false, [stroke([0.93, 0.96, 1], 4)]),
    pathGroup('CrossV', [[8, -16], [8, -4]], false, [stroke([0.98, 0.8, 0.08], 3.5)]),
    pathGroup('CrossH', [[2, -10], [14, -10]], false, [stroke([0.98, 0.8, 0.08], 3.5)])
  ], {
    p: { a: 1, k: [kf(0, [50, 52, 0], [50, 48, 0]), kf(30, [50, 48, 0], [50, 52, 0]), kf(60, [50, 52, 0])] }
  })
]);

// 3. Emergency Triage Radar (IGD Pro MRS)
const emergencyTriage = baseAnim('EmergencyTriage', 60, [
  shapeLayer(1, 'Radar1', [
    circleGroup('R1', 76, [stroke([0.96, 0.62, 0.04], 3)])
  ], {
    s: { a: 1, k: [kf(0, [40, 40, 100], [118, 118, 100]), kf(45, [118, 118, 100]), kf(60, [118, 118, 100])] },
    o: { a: 1, k: [kf(0, [90], [0]), kf(45, [0]), kf(60, [0])] }
  }),
  shapeLayer(2, 'Radar2', [
    circleGroup('R2', 76, [stroke([0.98, 0.75, 0.14], 2.5)])
  ], {
    s: { a: 1, k: [kf(15, [40, 40, 100], [118, 118, 100]), kf(60, [118, 118, 100])] },
    o: { a: 1, k: [kf(0, [0]), kf(15, [85], [0]), kf(60, [0])] }
  }),
  shapeLayer(3, 'CoreBadge', [
    circleGroup('Core', 44, [fill([0.96, 0.62, 0.04], 25), stroke([0.98, 0.75, 0.14], 3)]),
    pathGroup('Bolt', [[4, -13], [-8, 2], [0, 2], [-4, 13], [8, -2], [0, -2]], true, [fill([0.98, 0.8, 0.08], 100)])
  ], {
    s: { a: 1, k: [kf(0, [96, 96, 100], [106, 106, 100]), kf(30, [106, 106, 100], [96, 96, 100]), kf(60, [96, 96, 100])] }
  })
]);

// 4. Security Shield & Verified Check (Portal Login & Account Settings)
const securityShield = baseAnim('SecurityShield', 75, [
  shapeLayer(1, 'Halo', [
    circleGroup('H', 76, [stroke([0.15, 0.39, 0.92], 2)])
  ], {
    s: { a: 1, k: [kf(0, [85, 85, 100], [110, 110, 100]), kf(40, [110, 110, 100]), kf(75, [85, 85, 100])] },
    o: { a: 1, k: [kf(0, [45], [0]), kf(40, [0]), kf(75, [45])] }
  }),
  shapeLayer(2, 'ShieldShape', [
    pathGroup('Shield', [[0, -28], [24, -18], [22, 6], [0, 28], [-22, 6], [-24, -18]], true, [
      fill([0.11, 0.31, 0.85], 16),
      stroke([0.11, 0.31, 0.85], 4)
    ])
  ], {}, 75),
  shapeLayer(3, 'CheckMark', [
    {
      ty: 'gr',
      nm: 'Check',
      it: [
        {
          ty: 'sh',
          nm: 'Tick',
          ks: {
            a: 0,
            k: {
              c: false,
              v: [[-10, 1], [-2, 9], [12, -8]],
              i: [[0,0],[0,0],[0,0]],
              o: [[0,0],[0,0],[0,0]]
            }
          }
        },
        {
          ty: 'tm',
          nm: 'Trim',
          s: { a: 0, k: 0 },
          e: { a: 1, k: [kf(0, [0], [100]), kf(22, [100]), kf(62, [100], [0]), kf(75, [0])] },
          o: { a: 0, k: 0 },
          m: 1
        },
        stroke([0.02, 0.59, 0.41], 4.5),
        tr()
      ]
    }
  ], {}, 75)
]);

// 5. Clinical Report Document (Laporan Kematian & PP)
const documentReport = baseAnim('DocumentReport', 75, [
  shapeLayer(1, 'Page', [
    rectGroup('Sheet', 48, 60, 8, [0, 0], [fill([0.95, 0.25, 0.37], 16), stroke([0.99, 0.64, 0.69], 3.5)])
  ], {
    p: { a: 1, k: [kf(0, [50, 51, 0], [50, 48, 0]), kf(37, [50, 48, 0], [50, 51, 0]), kf(75, [50, 51, 0])] }
  }, 75),
  shapeLayer(2, 'Lines', [
    {
      ty: 'gr',
      nm: 'Line1',
      it: [
        { ty: 'sh', nm: 'P1', ks: { a: 0, k: { c: false, v: [[-13, -12], [13, -12]], i: [[0,0],[0,0]], o: [[0,0],[0,0]] } } },
        { ty: 'tm', nm: 'T1', s: { a: 0, k: 0 }, e: { a: 1, k: [kf(0, [0], [100]), kf(18, [100]), kf(65, [100], [0]), kf(75, [0])] }, o: { a: 0, k: 0 }, m: 1 },
        stroke([1, 1, 1], 3.5),
        tr()
      ]
    },
    {
      ty: 'gr',
      nm: 'Line2',
      it: [
        { ty: 'sh', nm: 'P2', ks: { a: 0, k: { c: false, v: [[-13, 0], [13, 0]], i: [[0,0],[0,0]], o: [[0,0],[0,0]] } } },
        { ty: 'tm', nm: 'T2', s: { a: 0, k: 0 }, e: { a: 1, k: [kf(12, [0], [100]), kf(30, [100]), kf(65, [100], [0]), kf(75, [0])] }, o: { a: 0, k: 0 }, m: 1 },
        stroke([0.99, 0.64, 0.69], 3.5),
        tr()
      ]
    },
    {
      ty: 'gr',
      nm: 'Line3',
      it: [
        { ty: 'sh', nm: 'P3', ks: { a: 0, k: { c: false, v: [[-13, 12], [5, 12]], i: [[0,0],[0,0]], o: [[0,0],[0,0]] } } },
        { ty: 'tm', nm: 'T3', s: { a: 0, k: 0 }, e: { a: 1, k: [kf(24, [0], [100]), kf(42, [100]), kf(65, [100], [0]), kf(75, [0])] }, o: { a: 0, k: 0 }, m: 1 },
        stroke([0.99, 0.64, 0.69], 3.5),
        tr()
      ]
    }
  ], {}, 75)
]);

// 6. Database Sync Nodes (Data Master & Async Loading)
const databaseSync = baseAnim('DatabaseSync', 60, [
  shapeLayer(1, 'OrbitRing', [
    circleGroup('Ring', 58, [stroke([0.18, 0.83, 0.75], 2.5)])
  ], {
    o: { a: 0, k: 50 }
  }),
  shapeLayer(2, 'OrbitNodes', [
    {
      ty: 'gr',
      nm: 'Nodes',
      it: [
        { ty: 'el', p: { a: 0, k: [0, -29] }, s: { a: 0, k: [12, 12] }, nm: 'N1' },
        { ty: 'el', p: { a: 0, k: [25, 15] }, s: { a: 0, k: [10, 10] }, nm: 'N2' },
        { ty: 'el', p: { a: 0, k: [-25, 15] }, s: { a: 0, k: [10, 10] }, nm: 'N3' },
        fill([0.18, 0.83, 0.75], 100),
        tr()
      ]
    }
  ], {
    r: { a: 1, k: [kf(0, [0], [360], { x: [0], y: [0] }, { x: [1], y: [1] }), kf(60, [360])] }
  }),
  shapeLayer(3, 'CoreHub', [
    circleGroup('Hub', 24, [fill([0.08, 0.72, 0.65], 35), stroke([0.37, 0.92, 0.83], 3.5)])
  ], {
    s: { a: 1, k: [kf(0, [92, 92, 100], [108, 108, 100]), kf(30, [108, 108, 100], [92, 92, 100]), kf(60, [92, 92, 100])] }
  })
]);

// 7. Maternity & Neonatal Care Heart (VK & Neonatus)
const maternityHeart = baseAnim('MaternityHeart', 60, [
  shapeLayer(1, 'SoftHalo', [
    circleGroup('H', 68, [stroke([0.99, 0.64, 0.69], 2.5)])
  ], {
    s: { a: 1, k: [kf(0, [80, 80, 100], [116, 116, 100]), kf(45, [116, 116, 100]), kf(60, [116, 116, 100])] },
    o: { a: 1, k: [kf(0, [75], [0]), kf(45, [0]), kf(60, [0])] }
  }),
  shapeLayer(2, 'HeartIcon', [
    pathGroup('Heart', [[0, 20], [-20, 0], [-20, -12], [-10, -20], [0, -10], [10, -20], [20, -12], [20, 0]], true, [
      fill([0.96, 0.25, 0.37], 40),
      stroke([0.99, 0.71, 0.77], 3.5)
    ])
  ], {
    s: { a: 1, k: [kf(0, [94, 94, 100], [108, 108, 100]), kf(18, [108, 108, 100], [96, 96, 100]), kf(36, [96, 96, 100], [104, 104, 100]), kf(60, [94, 94, 100])] }
  })
]);

// 8. Isolation Negative Pressure Barrier (BURN & ICU_ISO)
const isolationBarrier = baseAnim('IsolationBarrier', 60, [
  shapeLayer(1, 'BarrierRing', [
    {
      ty: 'gr',
      nm: 'Arc',
      it: [
        { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [64, 64] }, nm: 'E' },
        { ty: 'tm', nm: 'T', s: { a: 0, k: 0 }, e: { a: 0, k: 72 }, o: { a: 0, k: 0 }, m: 1 },
        stroke([0.98, 0.75, 0.14], 4),
        tr()
      ]
    }
  ], {
    r: { a: 1, k: [kf(0, [0], [360], { x: [0], y: [0] }, { x: [1], y: [1] }), kf(60, [360])] }
  }),
  shapeLayer(2, 'InnerRing', [
    {
      ty: 'gr',
      nm: 'ArcIn',
      it: [
        { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [40, 40] }, nm: 'E2' },
        { ty: 'tm', nm: 'T2', s: { a: 0, k: 0 }, e: { a: 0, k: 65 }, o: { a: 0, k: 0 }, m: 1 },
        stroke([0.2, 0.83, 0.6], 3.5),
        tr()
      ]
    }
  ], {
    r: { a: 1, k: [kf(0, [360], [0], { x: [0], y: [0] }, { x: [1], y: [1] }), kf(60, [0])] }
  }),
  shapeLayer(3, 'CoreDot', [
    circleGroup('C', 14, [fill([0.98, 0.75, 0.14], 100)])
  ], {
    s: { a: 1, k: [kf(0, [85, 85, 100], [115, 115, 100]), kf(30, [115, 115, 100], [85, 85, 100]), kf(60, [85, 85, 100])] }
  })
]);

// 9. Micro Toast Feedback Animations (Success, Warn, Info)
const toastSuccess = baseAnim('ToastSuccess', 40, [
  shapeLayer(1, 'Ring', [
    circleGroup('C', 76, [fill([0.06, 0.73, 0.51], 20), stroke([0.2, 0.83, 0.6], 6)])
  ], {
    s: { a: 1, k: [kf(0, [60, 60, 100], [100, 100, 100]), kf(15, [100, 100, 100]), kf(40, [100, 100, 100])] }
  }, 40),
  shapeLayer(2, 'Tick', [
    {
      ty: 'gr',
      nm: 'Check',
      it: [
        { ty: 'sh', nm: 'S', ks: { a: 0, k: { c: false, v: [[-18, 2], [-5, 15], [20, -14]], i: [[0,0],[0,0],[0,0]], o: [[0,0],[0,0],[0,0]] } } },
        { ty: 'tm', nm: 'T', s: { a: 0, k: 0 }, e: { a: 1, k: [kf(6, [0], [100]), kf(22, [100]), kf(40, [100])] }, o: { a: 0, k: 0 }, m: 1 },
        stroke([0.2, 0.88, 0.65], 8),
        tr()
      ]
    }
  ], {}, 40)
]);

const toastWarn = baseAnim('ToastWarn', 45, [
  shapeLayer(1, 'Ring', [
    circleGroup('C', 76, [fill([0.96, 0.25, 0.37], 22), stroke([0.98, 0.44, 0.52], 6)])
  ], {
    s: { a: 1, k: [kf(0, [85, 85, 100], [104, 104, 100]), kf(22, [104, 104, 100], [96, 96, 100]), kf(45, [96, 96, 100])] }
  }, 45),
  shapeLayer(2, 'Excl', [
    pathGroup('Bar', [[0, -18], [0, 4]], false, [stroke([0.99, 0.64, 0.69], 8)]),
    circleGroup('Dot', 9, [fill([0.99, 0.64, 0.69], 100)])
  ], {}, 45)
]);

const toastInfo = baseAnim('ToastInfo', 50, [
  shapeLayer(1, 'Orbit', [
    {
      ty: 'gr',
      nm: 'Arc',
      it: [
        { ty: 'el', p: { a: 0, k: [0, 0] }, s: { a: 0, k: [76, 76] }, nm: 'E' },
        { ty: 'tm', nm: 'T', s: { a: 0, k: 0 }, e: { a: 0, k: 75 }, o: { a: 0, k: 0 }, m: 1 },
        stroke([0.38, 0.65, 0.98], 6),
        tr()
      ]
    }
  ], {
    r: { a: 1, k: [kf(0, [0], [360], { x: [0], y: [0] }, { x: [1], y: [1] }), kf(50, [360])] }
  }, 50),
  shapeLayer(2, 'Dot', [
    circleGroup('I', 20, [fill([0.38, 0.65, 0.98], 100)])
  ], {}, 50)
]);

export const LOTTIE_ASSETS = {
  medicalPulse,
  hospitalBed,
  emergencyTriage,
  securityShield,
  documentReport,
  databaseSync,
  maternityHeart,
  isolationBarrier,
  toastSuccess,
  toastWarn,
  toastInfo
};
