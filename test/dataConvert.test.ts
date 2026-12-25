import { describe, expect, it } from "vitest";
import { csvToJson, csvToXml, jsonToCsv, jsonToSql, jsonToXml, jsonToYaml, parseYaml, splitCsvByRows, xmlToJson } from "../src/lib/dataConvert";

const SAMPLE = {
  name: "All For One",
  version: 2.3,
  local: true,
  missing: null,
  tags: ["pdf", "image tools"],
  nested: { a: 1, b: [1, 2, { c: "d" }] },
  tricky: "hello: world # not a comment",
  numericString: "007",
  multiline: "line one\nline two",
  items: [{ id: 1, label: "One" }, { id: 2, label: "Two" }],
};

describe("jsonToYaml and parseYaml", () => {
  it("emits readable YAML with nested mappings, lists and quoted tricky strings", () => {
    const yaml = jsonToYaml({ name: "Morrow", counts: [1, 2, 3], nested: { ok: true }, empty: [], none: null });
    expect(yaml).toContain("name: Morrow");
    expect(yaml).toContain("counts:\n  - 1\n  - 2\n  - 3");
    expect(yaml).toContain("nested:\n  ok: true");
    expect(yaml).toContain("empty: []");
    expect(yaml).toContain("none: null");
    expect(yaml.endsWith("\n")).toBe(true);
  });

  it("round-trips a complex JSON document through YAML", () => {
    const yaml = jsonToYaml(SAMPLE);
    const parsed = parseYaml(yaml);
    expect(parsed).toEqual(SAMPLE);
  });

  it("emits list-of-mappings in the compact dash form and parses it back", () => {
    const yaml = jsonToYaml({ servers: [{ host: "a.example", port: 80 }, { host: "b.example", port: 443 }] });
    expect(yaml).toContain("- host: a.example");
    expect(parseYaml(yaml)).toEqual({ servers: [{ host: "a.example", port: 80 }, { host: "b.example", port: 443 }] });
  });

  it("parses hand-written YAML with comments, quotes, flow collections, nulls and booleans", () => {
    const yaml = `# config
name: "My App" # inline comment
enabled: true
count: 0x10
ratio: 1.5
tags: [alpha, beta, "gamma delta"]
flow: { a: 1, b: two }
list:
  - one
  - 'two''s'
  - 3
empty:
tilde: ~
`;
    expect(parseYaml(yaml)).toEqual({
      name: "My App",
      enabled: true,
      count: 16,
      ratio: 1.5,
      tags: ["alpha", "beta", "gamma delta"],
      flow: { a: 1, b: "two" },
      list: ["one", "two's", 3],
      empty: null,
      tilde: null,
    });
  });

  it("allows a list at the same indentation as its key", () => {
    expect(parseYaml("items:\n- a\n- b\nnext: 1\n")).toEqual({ items: ["a", "b"], next: 1 });
  });

  it("supports literal and folded block scalars", () => {
    const literal = parseYaml("message: |\n  line one\n  line two\nother: 1\n");
    expect(literal).toEqual({ message: "line one\nline two\n", other: 1 });
    const folded = parseYaml("message: >-\n  one\n  two\nother: 2\n");
    expect(folded).toEqual({ message: "one two", other: 2 });
  });

  it("handles empty documents, root scalars and document markers", () => {
    expect(parseYaml("")).toBeNull();
    expect(parseYaml("---\njust a string\n...\n")).toBe("just a string");
    expect(parseYaml("42")).toBe(42);
    expect(parseYaml("true")).toBe(true);
  });

  it("reports tabs, bad indentation and unclosed quotes with line numbers", () => {
    expect(() => parseYaml("a: 1\n\tb: 2")).toThrow(/Line 2: tabs/);
    expect(() => parseYaml("a: 1\n   b: 2")).toThrow(/Line 2|indentation/i);
    expect(() => parseYaml('a: "unclosed')).toThrow(/Line 1.*never closed/i);
    expect(() => parseYaml("a: [1, 2")).toThrow(/Line 1.*must end with \]/i);
    expect(() => parseYaml("a: {x}")).toThrow(/needs a ": value"/i);
  });

  it("quotes strings that look like numbers, dates or booleans to keep their type", () => {
    const yaml = jsonToYaml({ zip: "01234", flag: "true", date: "2026-12-25", ratio: "1.5", plain: "hello-world" });
    expect(yaml).toContain('zip: "01234"');
    expect(yaml).toContain('flag: "true"');
    expect(yaml).toContain('date: "2026-12-25"');
    expect(parseYaml(yaml)).toEqual({ zip: "01234", flag: "true", date: "2026-12-25", ratio: "1.5", plain: "hello-world" });
  });
});

describe("jsonToXml and xmlToJson", () => {
  it("emits a well-formed XML document with an XML declaration", () => {
    const xml = jsonToXml({ name: "Morrow", items: [{ id: 1 }, { id: 2 }], ok: true, none: null });
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<root>')).toBe(true);
    expect(xml).toContain("<name>Morrow</name>");
    expect(xml).toContain("<items>\n    <item>\n      <id>1</id>\n    </item>");
    expect(xml).toContain("<ok>true</ok>");
    expect(xml).toContain("<none/>");
  });

  it("escapes text and attributes and promotes @attributes and #text on the root", () => {
    const xml = jsonToXml({ "@lang": "en", "@title": 'A "quoted" <tag>', "#text": "Hello & <world>", child: "x > y" }, { rootName: "doc" });
    expect(xml).toContain('<doc lang="en" title="A &quot;quoted&quot; &lt;tag&gt;">');
    expect(xml).toContain("Hello &amp; &lt;world&gt;");
    expect(xml).toContain("<child>x &gt; y</child>");
  });

  it("sanitises keys that aren't valid XML names and supports custom root names", () => {
    const xml = jsonToXml({ "first name": "Ada", "1st": "x" }, { rootName: "person", prefix: "n_" });
    expect(xml).toContain("<n_first_name>Ada</n_first_name>");
    expect(xml).toContain("<n_1st>x</n_1st>");
    expect(xml).toContain("<person>");
  });

  it("parses XML back to a wrapped JSON object with attributes, repeated elements and text", () => {
    const xml = `<library name="City"><book id="1"><title>A</title><tags><tag>x</tag><tag>y</tag></tags></book><book id="2"><title>B</title></book><note>plain text</note><empty/></library>`;
    expect(xmlToJson(xml)).toEqual({
      library: {
        "@name": "City",
        book: [
          { "@id": "1", title: "A", tags: { tag: ["x", "y"] } },
          { "@id": "2", title: "B" },
        ],
        note: "plain text",
        empty: null,
      },
    });
  });

  it("decodes entities, comments, CDATA and processing instructions", () => {
    const xml = `<?xml version="1.0"?><!-- top --><root><!-- inner --><a>&lt;tag&gt; &amp; &quot;q&quot; &#169; &#x1F600;</a><b><![CDATA[<raw> & stuff]]></b><c attr="x > y">ok</c></root>`;
    expect(xmlToJson(xml)).toEqual({
      root: { a: '<tag> & "q" © 😀', b: "<raw> & stuff", c: { "@attr": "x > y", "#text": "ok" } },
    });
  });

  it("converts structured data to XML and back, noting XML's text-only and repeated-item conventions", () => {
    const original = { name: "All For One", version: 2.3, local: true, tags: ["pdf", "image"], nested: { count: 2 } };
    // XML has no number/boolean types and arrays become repeated <item> elements, so the
    // round-trip is lossy in the documented ways: scalars return as strings, arrays as { item: [...] }.
    expect(xmlToJson(jsonToXml(original))).toEqual({
      root: {
        name: "All For One",
        version: "2.3",
        local: "true",
        tags: { item: ["pdf", "image"] },
        nested: { count: "2" },
      },
    });
  });

  it("reports malformed XML with line numbers", () => {
    expect(() => xmlToJson("<root><a></root>")).toThrow(/Line 1.*doesn't match/i);
    expect(() => xmlToJson("<root><a></root></root>")).toThrow(/Line 1/i);
    expect(() => xmlToJson("<root>")).toThrow(/never closed/i);
    expect(() => xmlToJson("")).toThrow(/no XML elements/i);
    expect(() => xmlToJson("<root><a x='1'></a></root>")).not.toThrow();
    expect(() => xmlToJson("<root attr=1></root>")).toThrow(/malformed attribute/i);
    expect(() => xmlToJson("<a/><b/>")).toThrow(/one root element/i);
  });
});

describe("CSV conversions", () => {
  const csv = `Name,Age,Active,Note\nAda,36,true,"Likes ""quotes"", commas"\nGrace,45,false,\nAlan,,true,Line1\n`;

  it("converts CSV to JSON objects with header names and type coercion", () => {
    expect(csvToJson(csv)).toEqual([
      { Name: "Ada", Age: 36, Active: true, Note: 'Likes "quotes", commas' },
      { Name: "Grace", Age: 45, Active: false, Note: "" },
      { Name: "Alan", Age: "", Active: true, Note: "Line1" },
    ]);
    expect(csvToJson("1,2\n3,4", { header: false })).toEqual([[1, 2], [3, 4]]);
    expect(csvToJson("a;b\n1;x", { delimiter: ";" })).toEqual([{ a: 1, b: "x" }]);
    expect(csvToJson("")).toEqual([]);
    expect(csvToJson("a,b\nnull,true")).toEqual([{ a: null, b: true }]);
  });

  it("converts CSV to XML rows with column-named elements", () => {
    const xml = csvToXml("Name,Score\nAda,10\nGrace,20\n");
    expect(xml).toContain("<rows>");
    expect(xml).toContain("  <row>\n    <Name>Ada</Name>\n    <Score>10</Score>\n  </row>");
    expect(xmlToJson(xml)).toEqual({ rows: { row: [{ Name: "Ada", Score: "10" }, { Name: "Grace", Score: "20" }] } });
    expect(csvToXml("")).toBe('<?xml version="1.0" encoding="UTF-8"?>\n<rows/>\n');
  });

  it("converts a JSON array of objects to CSV with headers and quoting", () => {
    const out = jsonToCsv([{ a: 1, b: "x,y" }, { a: 2, c: 'say "hi"' }]);
    expect(out).toBe('a,b,c\r\n1,"x,y",\r\n2,,"say ""hi"""\r\n');
    expect(jsonToCsv([[1, 2], [3, 4]], "\t")).toBe("1\t2\r\n3\t4\r\n");
    expect(jsonToCsv([])).toBe("");
    expect(() => jsonToCsv({ a: 1 })).toThrow(/JSON array/i);
    expect(() => jsonToCsv([1, 2])).toThrow(/every item/i);
  });

  it("converts a JSON array of objects to SQL INSERT statements and escapes quotes", () => {
    const sql = jsonToSql([{ id: 1, name: "O'Brien", active: true, meta: null }, { id: 2, name: "Bob", active: false, meta: "x" }], "users");
    expect(sql).toBe(
      'INSERT INTO "users" ("id", "name", "active", "meta") VALUES (1, \'O\'\'Brien\', TRUE, NULL);\n' +
        'INSERT INTO "users" ("id", "name", "active", "meta") VALUES (2, \'Bob\', FALSE, \'x\');\n',
    );
    expect(() => jsonToSql([])).toThrow(/non-empty JSON array/i);
    expect(() => jsonToSql([1, 2])).toThrow(/JSON object/i);
    expect(() => jsonToSql([{ a: 1 }], "bad table;")).toThrow(/Table name/i);
  });

  it("splits CSV into chunks that repeat the header", () => {
    const chunks = splitCsvByRows("a,b\n1,2\n3,4\n5,6\n7,8\n", 2);
    expect(chunks).toEqual(["a,b\r\n1,2\r\n3,4\r\n", "a,b\r\n5,6\r\n7,8\r\n"]);
    expect(splitCsvByRows("a,b\n", 5)).toEqual([]);
    expect(() => splitCsvByRows("a\n1", 0)).toThrow(/at least 1/i);
  });
});
