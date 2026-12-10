// Hand-verified waypoint tables for the ambient-life system. All positions are [lat, lon] (WGS84).
//
// Provenance: ferry / SeaBus / False Creek / Fraser lines are the OpenStreetMap `route=ferry` ways of the
// same services (© OpenStreetMap contributors, ODbL), thinned by hand and extended to the edge of the world
// square; the runway ends are the OSM `aeroway=runway` way 08R/26L. Everything else was placed by hand.
//
// Verification (2026-12-10, against data/terrain/landclass.bin, class 1 = sea-level water, 16 m cells):
//   * every ship path, resampled exactly as ships.js does, every 20 m, centre line and both hull sides;
//   * every anchored ship's whole hull for every wind direction it can swing to (245..305 deg);
//   * the cruise ship's 290 x 38 m footprint at the berth, the moorings, the float plane docks, the float
//     plane's water run (dock -> lift-off / touchdown -> dock, +-22 m) and the red / green buoys.
// Result: 0 points on land. Not checked against landclass: gull sites, the crow / geese lines, ski runs and
// tower beacons (they are in the air or on land on purpose). ships.verify() repeats the path / anchorage /
// berth check at run time and logs `[life] waypoint on land` if the terrain data ever disagrees.

/** English Bay anchorages (bulk carriers / container ships waiting for a berth). [lat, lon, kind] */
export const ANCHORAGES = [
  [49.2972, -123.1935, 'bulk'], [49.3068, -123.1985, 'bulk'], [49.2985, -123.2075, 'container'],
  [49.3078, -123.2125, 'bulk'], [49.2968, -123.2215, 'bulk'], [49.3062, -123.2262, 'bulk'],
  [49.2990, -123.2350, 'bulk'], [49.3085, -123.2410, 'container'], [49.2975, -123.2478, 'bulk'],
  [49.3150, -123.2190, 'bulk'], [49.2905, -123.2150, 'bulk'],
];

/** Canada Place cruise berth (east side of the pier). Pier axis bears ~58 deg (verified on the landclass grid). */
export const CRUISE_BERTH = { lat: 49.28861, lon: -123.10905, yawDeg: 58 };

/** SeaBus: Waterfront (south) -> Lonsdale Quay (north). */
export const SEABUS = [
  [49.2870, -123.1090], [49.2875, -123.1077], [49.2881, -123.1061], [49.2887, -123.1047], [49.2897, -123.1029],
  [49.2906, -123.1015], [49.2934, -123.0979], [49.2965, -123.0937], [49.2982, -123.0922], [49.3040, -123.0879],
  [49.3088, -123.0844],
];

/** Large ferries: terminal berth first, then out to the edge of the world square. */
export const FERRY_TSAWWASSEN_SOUTH = [
  [49.0061, -123.1317], [49.0059, -123.1320], [49.0043, -123.1342], [49.0031, -123.1373], [48.9600, -123.1955],
  [48.9185, -123.2515],
];
export const FERRY_TSAWWASSEN_WEST = [
  [49.0069, -123.1332], [49.0066, -123.1336], [49.0051, -123.1357], [49.0031, -123.1373], [49.0024, -123.1411],
  [49.0000, -123.1727], [49.0001, -123.2015], [49.0037, -123.2170], [49.0500, -123.3143],
];
export const FERRY_HORSESHOE_BAY = [
  [49.3764, -123.2721], [49.3770, -123.2720], [49.3779, -123.2719], [49.3802, -123.2713], [49.3820, -123.2726],
  [49.3832, -123.2747], [49.3839, -123.2779], [49.3840, -123.2808], [49.3837, -123.2834], [49.3829, -123.2869],
  [49.3820, -123.2901], [49.3808, -123.2935], [49.3795, -123.2960], [49.3781, -123.2980], [49.3753, -123.3008],
  [49.3724, -123.3032], [49.3560, -123.3150],
];

/** Fraser River main (south) arm channel centreline, upstream (Alex Fraser Bridge) -> downstream (Steveston). */
export const FRASER_MAIN_ARM = [
  [49.1581, -122.9501], [49.1569, -122.9532], [49.1573, -122.9593], [49.1580, -122.9713],
  [49.1575, -122.9778], [49.1558, -122.9861], [49.1543, -122.9973], [49.1526, -123.0068], [49.1492, -123.0253],
  [49.1469, -123.0353], [49.1445, -123.0415], [49.1412, -123.0471], [49.1260, -123.0660], [49.1233, -123.0713],
  [49.1211, -123.0769], [49.1107, -123.1131], [49.1085, -123.1239], [49.1080, -123.1349], [49.1092, -123.1516],
  [49.1126, -123.1683], [49.1269, -123.2144],
];

/** False Creek passenger-ferry line: Aquatic Centre -> Granville Island -> David Lam -> Yaletown -> The Village. */
export const FALSE_CREEK = [
  [49.2766, -123.1369], [49.2760, -123.1368], [49.2744, -123.1357], [49.2736, -123.1358], [49.2732, -123.1360],
  [49.2735, -123.1347], [49.2731, -123.1340], [49.2716, -123.1316], [49.2706, -123.1299], [49.2703, -123.1289],
  [49.2701, -123.1281], [49.2700, -123.1272], [49.2700, -123.1260], [49.2703, -123.1253], [49.2703, -123.1246],
  [49.2701, -123.1216], [49.2701, -123.1194], [49.2704, -123.1175], [49.2710, -123.1163], [49.2714, -123.1167],
  [49.2718, -123.1170], [49.2718, -123.1158], [49.2722, -123.1137], [49.2734, -123.1105], [49.2737, -123.1096],
  [49.2730, -123.1068], [49.2727, -123.1058],
];
/** English Bay ferry hop: Maritime Museum -> Aquatic Centre -> Granville Island. */
export const FALSE_CREEK_WEST = [
  [49.2787, -123.1470], [49.2790, -123.1455], [49.2792, -123.1442], [49.2790, -123.1429], [49.2788, -123.1422],
  [49.2768, -123.1374], [49.2760, -123.1368], [49.2744, -123.1357], [49.2738, -123.1346], [49.2728, -123.1339],
];

/** Sailing loops (closed). */
export const SAIL_LOOPS = [
  [[49.2815, -123.1580], [49.2850, -123.1660], [49.2890, -123.1610], [49.2872, -123.1520], [49.2830, -123.1500]],
  [[49.2840, -123.1950], [49.2880, -123.2100], [49.2930, -123.2010], [49.2905, -123.1830], [49.2850, -123.1800]],
  [[49.2960, -123.1660], [49.3010, -123.1740], [49.3045, -123.1680], [49.2995, -123.1630]],
];
/** Boats lying at anchor / on moorings. [lat, lon, yawDeg] */
export const MOORED = [
  [49.2712, -123.1232, 70], [49.2709, -123.1222, 250], [49.2705, -123.1212, 80], [49.2731, -123.1082, 300],
  [49.2788, -123.1492, 280], [49.2783, -123.1503, 100],
];

/** YVR south runway 08R/26L pavement ends (OSM). West end = 08R threshold, east end = 26L threshold. */
export const RUNWAY_SOUTH = { west: [49.1901, -123.2078], east: [49.1844, -123.1576] };

/**
 * Float planes, Coal Harbour: dock -> taxi out past Brockton Point -> take-off run to the north-west through
 * First Narrows -> over the Lions Gate Bridge -> out over English Bay. Index RUN_START is where the run begins.
 */
export const FLOATPLANE_PATH = [
  [49.2909, -123.1178], [49.2921, -123.1150], [49.2944, -123.1110], [49.2970, -123.1079], [49.2992, -123.1073],
  [49.3009, -123.1080], [49.3050, -123.1172], [49.3103, -123.1293], [49.3156, -123.1412], [49.3160, -123.1489],
  [49.3156, -123.1565], [49.3121, -123.1988], [49.3040, -123.2553], [49.2990, -123.3170],
];
export const FLOATPLANE_RUN_START = 5;
/** Float planes tied up at the Coal Harbour docks. [lat, lon, yawDeg] */
export const FLOATPLANE_DOCK = [
  [49.2906, -123.1186, 40], [49.2904, -123.1190, 40],
];

/** Gull colonies: [lat, lon, orbit radius m, height m]. */
export const GULL_SITES = [
  [49.2710, -123.1340, 70, 26], [49.2745, -123.1545, 90, 22], [49.2865, -123.1435, 90, 24], [49.2915, -123.1235, 80, 28],
  [49.2893, -123.1100, 100, 46], [49.3090, -123.0835, 80, 26], [49.3030, -123.1565, 90, 24], [49.2735, -123.1950, 100, 22],
  [49.1235, -123.1830, 90, 22], [49.3760, -123.2725, 80, 26], [49.0063, -123.1312, 100, 30], [49.3245, -123.1530, 90, 22],
  [49.2735, -123.1040, 70, 30], [49.2005, -122.9120, 80, 24],
];
/** Crow commute at dusk: from the West End east to the Still Creek roost (Burnaby). */
export const CROW_STREAM = { from: [49.2790, -123.1750], to: [49.2615, -123.0050], height: 70 };
/** Geese: a V crossing from Lost Lagoon over downtown and False Creek to Trout Lake. */
export const GEESE_LINE = { from: [49.2960, -123.1410], to: [49.2560, -123.0620], height: 110 };

/** Ski hills lit at night: lodge + runs as [lat, lon, bearingDeg (downhill), lengthM, fallbackTopElevation]. */
export const SKI_RUNS = [
  [49.3805, -123.0815, 215, 1150, 1120], [49.3855, -123.0765, 215, 620, 1230], [49.3792, -123.0790, 190, 520, 1100],
  [49.3965, -123.2045, 150, 900, 1150], [49.4045, -123.1960, 200, 1200, 1380], [49.3990, -123.2105, 120, 600, 1180],
  [49.3690, -122.9460, 200, 900, 1100], [49.3745, -122.9435, 190, 700, 1230],
];

/** Red aircraft-warning beacons: [lat, lon, height above ground / water (m)]. */
export const BEACONS = [
  [49.2846, -123.1118, 177], // Harbour Centre
  [49.2859, -123.1233, 201], // Living Shangri-La
  [49.2857, -123.1212, 188], // Paradox / former Trump tower
  [49.2800, -123.1265, 158], // One Wall Centre
  [49.2836, -123.1195, 157], // Hotel Georgia residences
  [49.2757, -123.1310, 151], // Vancouver House
  [49.31325, -123.14045, 111], // Lions Gate south tower
  [49.31735, -123.13735, 111], // Lions Gate north tower
  [49.2265, -122.9990, 150], // Metrotown
  [49.1594, -122.9425, 154], // Alex Fraser Bridge
  [49.2203, -122.8137, 163], // Port Mann Bridge
  [49.3535, -122.9565, 60], // Seymour broadcast towers
  [49.2790, -122.9120, 50], // Burnaby Mountain
];

/** Harbour navigation lights: [lat, lon, height m, kind] kind: 'r' red flash, 'g' green flash, 'w' lighthouse. */
export const NAV_LIGHTS = [
  [49.3009, -123.1170, 12, 'w'], // Brockton Point
  [49.3142, -123.1418, 10, 'w'], // Prospect Point
  [49.3304, -123.2647, 33, 'w'], // Point Atkinson
  [49.3165, -123.1440, 4, 'g'], [49.3148, -123.1385, 4, 'r'], // First Narrows
  [49.3020, -123.1120, 4, 'r'], [49.2985, -123.1040, 4, 'g'], // Burnaby Shoal / Brockton
  [49.2925, -123.1085, 4, 'g'], [49.2890, -123.1035, 4, 'r'], // inner harbour
  [49.2795, -123.1490, 4, 'g'], [49.2782, -123.1412, 4, 'r'], // False Creek entrance
  [49.2930, -123.1700, 4, 'r'], [49.3100, -123.1750, 4, 'g'], // English Bay
];
