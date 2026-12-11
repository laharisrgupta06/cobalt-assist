/**
 * @cobalt/core — pure COBOL analysis engine (no network, no child processes, no file writes).
 */
export const CORE_VERSION = "0.2.0";

export type { Origin, Diagnostic, Severity } from "./types.js";
export {
  readFixedFormat,
  stripInlineComment,
  type SourceLine,
  type LineKind,
} from "./cobol/source.js";
export {
  preprocess,
  parseCopyStatement,
  applyReplacements,
  mapResolver,
  type ExpandedLine,
  type CopyDirective,
  type CopybookResolver,
  type Replacement,
  type PreprocessResult,
} from "./cobol/preprocess.js";
export { tokenize, splitEntries, type Token, type TokenKind } from "./cobol/tokenize.js";
export {
  decodePic,
  expandPic,
  describePic,
  storageSize,
  normaliseUsage,
  type PicInfo,
  type PicCategory,
  type Usage,
} from "./cobol/pic.js";
export {
  parseEntry,
  parseDataEntries,
  type DataItem,
  type DataDivision,
  type DataSection,
  type Literal,
  type ConditionName,
  type OccursInfo,
  type FdEntry,
} from "./cobol/parse-data.js";
export {
  computeLayout,
  decodeRecord,
  decodeDisplayNumeric,
  formatDisplayValue,
  initialImage,
  findConstantTables,
  type DecodedField,
  type ConstantTable,
} from "./cobol/layout.js";
export {
  buildProgramModel,
  buildCopybookModel,
  findItem,
  type ProgramModel,
  type CopybookModel,
  type SelectEntry,
} from "./cobol/program.js";
