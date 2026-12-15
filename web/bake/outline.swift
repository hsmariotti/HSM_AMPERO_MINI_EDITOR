// Writes texts with the system's own text engine (CoreText, the one Safari uses) and gives back the
// outline of every letter, so that the drawings can carry their lettering as shapes, with no font.
//   swiftc -O outline.swift -o outline && ./outline jobs.json shapes.json
// jobs.json:  { "fonts": { id: { "ps": "Futura-Bold", "oblique": 14 } | { "file": "x.ttf" } | { "mono": "heavy" } },
//               "jobs":  [ { "font": id, "text": "Emperor Clean", "lig": true } ] }
// A "lig": false job is written without ligatures, as a browser does when letters are spaced out.
// Everything is drawn at 1000 units to the em, y pointing down, the baseline at 0.
import AppKit
import CoreText
import Foundation

struct FontSpec: Decodable { let ps: String?; let file: String?; let mono: String?; let oblique: Double? }
struct Job: Decodable { let font: String; let text: String; let lig: Bool }
struct Input: Decodable { let fonts: [String: FontSpec]; let jobs: [Job] }

func fail(_ message: String) -> Never {
  FileHandle.standardError.write((message + "\n").data(using: .utf8)!)
  exit(1)
}

let SIZE: CGFloat = 1000

func open(_ spec: FontSpec) -> CTFont {
  if let ps = spec.ps {
    let font = CTFontCreateWithName(ps as CFString, SIZE, nil)
    if (CTFontCopyPostScriptName(font) as String) != ps { fail("font not found: \(ps)") }
    return font
  }
  if let file = spec.file {
    guard let list = CTFontManagerCreateFontDescriptorsFromURL(URL(fileURLWithPath: file) as CFURL) as? [CTFontDescriptor],
          let first = list.first else { fail("cannot open \(file)") }
    return CTFontCreateWithFontDescriptor(first, SIZE, nil)
  }
  if let mono = spec.mono {
    let weights: [String: NSFont.Weight] = ["regular": .regular, "semibold": .semibold, "bold": .bold, "heavy": .heavy, "black": .black]
    return NSFont.monospacedSystemFont(ofSize: SIZE, weight: weights[mono] ?? .regular) as CTFont
  }
  fail("empty font spec")
}

func number(_ v: CGFloat) -> String {
  let r = (v * 10).rounded() / 10
  return r == r.rounded() ? String(Int(r)) : "\(r)"
}

/// `slant`: degrees of leaning, for a face a browser has no italic of and leans by itself.
func outline(_ font: CTFont, _ glyph: CGGlyph, slant: Double) -> String {
  var lean = CGAffineTransform(a: 1, b: 0, c: CGFloat(tan(slant * Double.pi / 180)), d: 1, tx: 0, ty: 0)
  let made = slant == 0 ? CTFontCreatePathForGlyph(font, glyph, nil) : CTFontCreatePathForGlyph(font, glyph, &lean)
  guard let path = made else { return "" }
  var d = ""
  path.applyWithBlock { pointer in
    let e = pointer.pointee
    let p = e.points
    func pt(_ i: Int) -> String { "\(Int(p[i].x.rounded())) \(Int((-p[i].y).rounded()))" }   // whole units: a thousandth of the letter
    switch e.type {
    case .moveToPoint: d += "M" + pt(0)
    case .addLineToPoint: d += "L" + pt(0)
    case .addQuadCurveToPoint: d += "Q" + pt(0) + " " + pt(1)
    case .addCurveToPoint: d += "C" + pt(0) + " " + pt(1) + " " + pt(2)
    case .closeSubpath: d += "Z"
    @unknown default: break
    }
  }
  return d
}

guard CommandLine.arguments.count == 3 else { fail("usage: outline jobs.json shapes.json") }
let input = try JSONDecoder().decode(Input.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
var fonts: [String: CTFont] = [:]
for (id, spec) in input.fonts { fonts[id] = open(spec) }

var glyphs: [String: String] = [:]
var strings: [[String: Any]] = []
var used: [String: Set<String>] = [:]
for job in input.jobs {
  guard let font = fonts[job.font] else { fail("unknown font id \(job.font)") }
  let attributed = NSAttributedString(string: job.text, attributes: [
    NSAttributedString.Key(kCTFontAttributeName as String): font,
    NSAttributedString.Key(kCTLigatureAttributeName as String): job.lig ? 1 : 0,
  ])
  let line = CTLineCreateWithAttributedString(attributed)
  var ascent: CGFloat = 0, descent: CGFloat = 0, leading: CGFloat = 0
  let width = CTLineGetTypographicBounds(line, &ascent, &descent, &leading)
  var placed: [[Any]] = []
  var missing = false
  for run in CTLineGetGlyphRuns(line) as! [CTRun] {
    let attrs = CTRunGetAttributes(run) as NSDictionary
    let runFont = attrs[kCTFontAttributeName as String] as! CTFont
    let ps = CTFontCopyPostScriptName(runFont) as String
    let n = CTRunGetGlyphCount(run)
    var ids = [CGGlyph](repeating: 0, count: n), at = [CGPoint](repeating: .zero, count: n)
    var where_ = [CFIndex](repeating: 0, count: n)
    CTRunGetGlyphs(run, CFRangeMake(0, n), &ids)
    CTRunGetPositions(run, CFRangeMake(0, n), &at)
    CTRunGetStringIndices(run, CFRangeMake(0, n), &where_)
    for i in 0..<n {
      if ids[i] == 0 { missing = true }
      let slant = input.fonts[job.font]?.oblique ?? 0
      let key = "\(ps)\(slant == 0 ? "" : "/\(Int(slant))"):\(ids[i])"
      if glyphs[key] == nil { glyphs[key] = outline(runFont, ids[i], slant: slant) }
      if !(glyphs[key]!.isEmpty) { placed.append([key, Double(number(at[i].x)) ?? 0, where_[i]]) }
    }
    used[job.font, default: []].insert(ps)
  }
  strings.append(["font": job.font, "text": job.text, "lig": job.lig, "w": Double(number(CGFloat(width))) ?? 0, "g": placed, "missing": missing])
}
var faces: [String: [String]] = [:]
for (id, set) in used { faces[id] = set.sorted() }
let out: [String: Any] = ["glyphs": glyphs, "strings": strings, "faces": faces]
try JSONSerialization.data(withJSONObject: out, options: [.sortedKeys]).write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
print("\(strings.count) texts, \(glyphs.count) different letters")
