// Loaded by `node --import` ahead of the program (the image and the test installation), so that
// recording starts before the libraries it watches are loaded.
import { startTracing } from './platform/tracing-sdk.ts'

startTracing()
