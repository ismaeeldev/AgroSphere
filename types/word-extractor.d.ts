// word-extractor ships no type declarations (Module 11.1 uses it for legacy .doc text extraction).
declare module "word-extractor" {
  interface WordDocument {
    getBody(): string;
  }
  export default class WordExtractor {
    extract(source: Buffer | string): Promise<WordDocument>;
  }
}
