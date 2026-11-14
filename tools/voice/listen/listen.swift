// listen: on-device speech to text for the voice booth, with word times.
//
//   listen --stdin [--rate 48000] [--words "Ghidra,Mesen"]   mono float32 little-endian PCM on stdin
//   listen --file voice.wav [--words ...]                      a whole file
//   listen --mic-status                                         authorized, notDetermined, denied or restricted (never asks)
//
// Prints one JSON object per line: {"final":bool,"text":"...","words":[{"w":"...","s":1.23,"e":1.50}]}. Times are seconds from
// the start of the audio. Volatile (fast, may change) results come first, then the final one for the same stretch. Uses
// macOS 26's SpeechAnalyzer on this Mac only: no audio leaves the machine.
import AVFoundation
import Foundation
import Speech

func emit(_ r: SpeechTranscriber.Result) {
    var words: [[String: Any]] = []
    for run in r.text.runs {
        let w = String(r.text[run.range].characters).trimmingCharacters(in: .whitespaces)
        if w.isEmpty { continue }
        var o: [String: Any] = ["w": w]
        if let tr = run.audioTimeRange {
            o["s"] = (tr.start.seconds * 1000).rounded() / 1000
            o["e"] = (tr.end.seconds * 1000).rounded() / 1000
        }
        words.append(o)
    }
    let obj: [String: Any] = ["final": r.isFinal, "text": String(r.text.characters), "words": words,
                              "s": r.range.start.seconds, "e": r.range.end.seconds]
    if let d = try? JSONSerialization.data(withJSONObject: obj), let s = String(data: d, encoding: .utf8) {
        print(s)
        fflush(stdout)
    }
}

func fail(_ m: String) -> Never {
    FileHandle.standardError.write("listen: \(m)\n".data(using: .utf8)!)
    exit(1)
}

let args = CommandLine.arguments
func opt(_ name: String) -> String? {
    guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
    return args[i + 1]
}

// yt doctor asks this: does the app running this have the microphone? It never shows the permission dialog.
if args.contains("--mic-status") {
    switch AVCaptureDevice.authorizationStatus(for: .audio) {
    case .authorized: print("authorized")
    case .notDetermined: print("notDetermined")
    case .denied: print("denied")
    case .restricted: print("restricted")
    @unknown default: print("unknown")
    }
    exit(0)
}

// ---- record: the take itself, through macOS's own capture path (AVCaptureSession, as QuickTime records) ----
//   listen --record out.wav [--device "MacBook Pro Microphone"]
// Prints {"started":<unix seconds>} when the first audio is written, records until stdin closes, then prints {"done":true}.
final class Recorder: NSObject, AVCaptureFileOutputRecordingDelegate {
    var finished: CheckedContinuation<Void, Never>?
    func fileOutput(_ output: AVCaptureFileOutput, didStartRecordingTo fileURL: URL, from connections: [AVCaptureConnection]) {
        print("{\"started\":\(Date().timeIntervalSince1970)}")
        fflush(stdout)
    }
    func fileOutput(_ output: AVCaptureFileOutput, didFinishRecordingTo outputFileURL: URL, from connections: [AVCaptureConnection], error: Error?) {
        if let error { FileHandle.standardError.write("listen: recording: \(error.localizedDescription)\n".data(using: .utf8)!) }
        print("{\"done\":true}")
        fflush(stdout)
        finished?.resume()
        finished = nil
    }
}

if let out = opt("--record") {
    guard await AVCaptureDevice.requestAccess(for: .audio) else {
        fail("no microphone access: allow it for the app that started the booth in System Settings > Privacy & Security > Microphone")
    }
    let devices = AVCaptureDevice.DiscoverySession(deviceTypes: [.microphone, .external], mediaType: .audio, position: .unspecified).devices
    let want = opt("--device")
    guard let device = devices.first(where: { want != nil && $0.localizedName == want }) ?? AVCaptureDevice.default(for: .audio) else { fail("no microphone") }
    let session = AVCaptureSession()
    let input = try AVCaptureDeviceInput(device: device)
    guard session.canAddInput(input) else { fail("cannot use \(device.localizedName)") }
    session.addInput(input)
    let file = AVCaptureAudioFileOutput()
    file.audioSettings = [AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: 48000, AVNumberOfChannelsKey: 1,
                          AVLinearPCMBitDepthKey: 24, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false]
    guard session.canAddOutput(file) else { fail("cannot record from \(device.localizedName)") }
    session.addOutput(file)
    session.startRunning()
    FileHandle.standardError.write("listen: recording from \(device.localizedName)\n".data(using: .utf8)!)
    let recorder = Recorder()
    file.startRecording(to: URL(fileURLWithPath: out), outputFileType: .wav, recordingDelegate: recorder)
    // record until whoever started us closes stdin
    await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
        DispatchQueue.global().async {
            while !FileHandle.standardInput.availableData.isEmpty {}
            c.resume()
        }
    }
    await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
        recorder.finished = c
        file.stopRecording()
    }
    session.stopRunning()
    exit(0)
}

let locale = Locale(identifier: "en-US")
let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [],
                                    reportingOptions: args.contains("--stdin") ? [.volatileResults] : [],
                                    attributeOptions: [.audioTimeRange])

// the speech model is installed on demand the first time
if let req = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
    FileHandle.standardError.write("listen: installing the on-device speech model…\n".data(using: .utf8)!)
    try await req.downloadAndInstall()
}

let context = AnalysisContext()
if let w = opt("--words") {
    context.contextualStrings[.general] = w.split(separator: ",").map { String($0) }
}

let reader = Task {
    do {
        for try await r in transcriber.results { emit(r) }
    } catch { fail("results: \(error)") }
}

if let file = opt("--file") {
    let f = try AVAudioFile(forReading: URL(fileURLWithPath: file))
    let analyzer = try await SpeechAnalyzer(inputAudioFile: f, modules: [transcriber], analysisContext: context, finishAfterFile: true)
    _ = analyzer
    _ = await reader.result
    exit(0)
}

guard args.contains("--stdin") else { fail("give --stdin or --file") }
let rate = Double(opt("--rate") ?? "48000") ?? 48000
guard let inFormat = AVAudioFormat(commonFormat: .pcmFormatFloat32, sampleRate: rate, channels: 1, interleaved: false) else { fail("bad rate") }
guard let target = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber], considering: inFormat) else { fail("no audio format for the transcriber") }
guard let converter = AVAudioConverter(from: inFormat, to: target) else { fail("no converter") }

let (stream, cont) = AsyncStream<AnalyzerInput>.makeStream()
let analyzer = SpeechAnalyzer(modules: [transcriber])
try await analyzer.setContext(context)
try await analyzer.start(inputSequence: stream)

// read stdin in ~50 ms blocks, convert to the transcriber's format, feed it
let block = Int(rate * 0.05) * 4
let input = FileHandle.standardInput
var pending = Data()
while true {
    let d = input.availableData
    if d.isEmpty { break }
    pending.append(d)
    while pending.count >= block {
        let chunk = pending.prefix(block)
        pending.removeFirst(block)
        let frames = AVAudioFrameCount(chunk.count / 4)
        guard let buf = AVAudioPCMBuffer(pcmFormat: inFormat, frameCapacity: frames) else { continue }
        buf.frameLength = frames
        chunk.withUnsafeBytes { raw in
            let src = raw.bindMemory(to: Float.self)
            buf.floatChannelData![0].update(from: src.baseAddress!, count: Int(frames))
        }
        let outCap = AVAudioFrameCount(Double(frames) * target.sampleRate / rate) + 64
        guard let out = AVAudioPCMBuffer(pcmFormat: target, frameCapacity: outCap) else { continue }
        var fed = false
        var err: NSError?
        converter.convert(to: out, error: &err) { _, status in
            if fed { status.pointee = .noDataNow; return nil }
            fed = true
            status.pointee = .haveData
            return buf
        }
        if out.frameLength > 0 { cont.yield(AnalyzerInput(buffer: out)) }
    }
}
cont.finish()
try await analyzer.finalizeAndFinishThroughEndOfInput()
_ = await reader.result
