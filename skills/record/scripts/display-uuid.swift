import ColorSync
import CoreGraphics
let u = CGDisplayCreateUUIDFromDisplayID(CGMainDisplayID())!.takeRetainedValue()
print(CFUUIDCreateString(nil, u)! as String)
