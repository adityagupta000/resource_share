import type { Readable } from "node:stream";

export interface LocalPrivateStorageConfig {
  backend: "local";
  root: string;
}

export interface S3PrivateStorageConfig {
  backend: "s3";
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}

export type PrivateStorageConfig =
  | LocalPrivateStorageConfig
  | S3PrivateStorageConfig;

export function getPrivateStorageConfig(
  env?: Record<string, string | undefined>,
): PrivateStorageConfig;
export function putPrivateObject(
  storageKey: string,
  body: Buffer,
  contentType: string,
  config: S3PrivateStorageConfig,
): Promise<void>;
export function getPrivateObject(
  storageKey: string,
  range: string | undefined,
  config: S3PrivateStorageConfig,
): Promise<{
  Body?: Readable;
  ContentLength?: number;
}>;
export function deletePrivateObject(
  storageKey: string,
  config: S3PrivateStorageConfig,
): Promise<void>;
export function listPrivateObjects(
  config: S3PrivateStorageConfig,
): Promise<string[]>;
export function downloadPrivateObjectToFile(
  storageKey: string,
  destination: string,
  config: S3PrivateStorageConfig,
): Promise<void>;
