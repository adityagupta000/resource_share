const WEB_VITALS_THRESHOLDS = {
  LCP: {
    GOOD: 2500,
    NEEDS_IMPROVEMENT: 4000,
    POOR: Infinity,
  },
  CLS: {
    GOOD: 0.1,
    NEEDS_IMPROVEMENT: 0.25,
    POOR: Infinity,
  },
  INP: {
    GOOD: 200,
    NEEDS_IMPROVEMENT: 500,
    POOR: Infinity,
  },
  FID: {
    GOOD: 100,
    NEEDS_IMPROVEMENT: 300,
    POOR: Infinity,
  },
};

export function reportWebVitals(metric: any) {
  const { name, value } = metric;
  const thresholds =
    WEB_VITALS_THRESHOLDS[name as keyof typeof WEB_VITALS_THRESHOLDS];

  if (!thresholds) return;

  if (value <= thresholds.GOOD) {
    console.log(`${name}: ${value.toFixed(2)} (Good)`);
  } else if (value <= thresholds.NEEDS_IMPROVEMENT) {
    console.warn(`${name}: ${value.toFixed(2)} (Needs Improvement)`);
  } else {
    console.error(`${name}: ${value.toFixed(2)} (Poor)`);
  }
}
