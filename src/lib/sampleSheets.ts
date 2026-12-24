/** Built-in sample tables so the document tools work without picking a file. */

export const SAMPLE_CSV_NAME = "allforone-sample-sales.csv";

export const SAMPLE_CSV = [
  "Region,Item,Units,Unit price,Revenue,Notes",
  'North,Trail camera,14,170,2380,"Restocked twice, sold out in July"',
  "North,Field notebook,52,15,780,",
  "North,Compass,21,24,504,New supplier",
  "South,Wool socks,31,20,620,",
  "South,Headlamp,40,28,1120,Promo bundle",
  "South,Map set,12,22,264,",
  "East,Camp stove,9,205,1845,\"Two large orders, one kiosk\"",
  "East,Rain shell,17,175,2975,Low stock",
  "West,Water filter,23,55,1265,Pilot launch",
  "West,Map set,12,22,264,",
  "West,Dry bag,18,26,468,",
  "",
].join("\n");

export const SAMPLE_JSON_NAME = "allforone-sample-orders.json";

export const SAMPLE_JSON = `${JSON.stringify(
  [
    { order: "P-1041", region: "North", item: "Trail camera", units: 2, paid: true },
    { order: "P-1042", region: "East", item: "Camp stove", units: 1, paid: true },
    { order: "P-1043", region: "South", item: "Wool socks", units: 4, paid: false },
    { order: "P-1044", region: "West", item: "Water filter", units: 1, paid: true },
  ],
  null,
  2,
)}\n`;
