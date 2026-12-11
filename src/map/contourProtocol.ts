export interface ContourWorkerRequest {
  type: 'render';
  id: number;
  cssWidth: number;
  cssHeight: number;
  dpr: number;
  originX: number;
  originY: number;
  scale: number;
  demZoom: number;
  mapZoom: number;
  imageWidth: number;
  imageHeight: number;
  imageData: Uint8ClampedArray;
  baseInterval: number;
  previousInterval: number | null;
}

export type ContourWorkerResponse =
  | {
      type: 'rendered';
      id: number;
      blob: Blob;
      interval: number;
      majorInterval: number;
      minHeight: number;
      maxHeight: number;
    }
  | { type: 'error'; id: number; message: string };
