/**
 * Public barrel exports for the Swagger 2.0 and OpenAPI 3.0 / 3.1 importer module.
 *
 * @author Yusuf F. Adiputera
 */

export type {
  OpenApiDetectionResult,
  OpenApiDocument,
  OpenApiImportOptions,
  OpenApiImportResult,
  OpenApiSpecVersion,
  ResolvedOpenApiServer,
} from './types';
export {
  classifyOpenApiDocument,
  detectOpenApiSpec,
  isStrictOpenApiSpecText,
  isYamlCandidateFile,
  parseSpecDocument,
} from './detect';
export { decodeJsonPointerSegment, lookupLocalPointer, resolveLocalRef, resolveLocalRefDetailed } from './refResolver';
export { generateSampleFromSchema, jsonValueToXmlSample } from './schemaSample';
export { extractSecuritySchemes, resolveSecurityRequirement } from './authMapper';
export { extractExplicitResponseExamples } from './responseExamples';
export { convertOpenApiDocument, importOpenApiSpec } from './importer';
