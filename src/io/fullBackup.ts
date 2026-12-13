import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { AppSettings, PlanDocument } from '../domain/types';
import type { DocumentVersion } from '../persistence/versionPolicy';
import { parseDocumentBackup, parseSettingsValue, parseVersionList } from './documentBackup';

export const FULL_BACKUP_FORMAT = 'trail-guardian-studio-backup';
export const FULL_BACKUP_VERSION = 2;

export interface FullBackupPayload {
  documents: PlanDocument[];
  versionsByDocument: Record<string, DocumentVersion[]>;
  settings?: Partial<AppSettings>;
  appVersion?: string;
}

export interface FullBackupDocumentEntry {
  document: PlanDocument;
  versions?: DocumentVersion[];
}

export interface ParsedFullBackup {
  documents: FullBackupDocumentEntry[];
  settings?: Partial<AppSettings>;
  appVersion?: string;
  exportedAt?: number;
  warnings: string[];
}

interface Manifest {
  format: string;
  version: number;
  appVersion?: string;
  exportedAt?: number;
  documentCount?: number;
  versionCount?: number;
  includes?: { versions?: boolean; settings?: boolean };
}

export function buildFullBackupArchive(payload: FullBackupPayload, exportedAt = Date.now()): Uint8Array {
  const archive: Record<string, Uint8Array> = {};
  const versionCount = Object.values(payload.versionsByDocument).reduce(
    (total, versions) => total + versions.length,
    0,
  );
  const manifest: Manifest = {
    format: FULL_BACKUP_FORMAT,
    version: FULL_BACKUP_VERSION,
    appVersion: payload.appVersion,
    exportedAt,
    documentCount: payload.documents.length,
    versionCount,
    includes: {
      versions: versionCount > 0,
      settings: Boolean(payload.settings),
    },
  };
  archive['manifest.json'] = strToU8(JSON.stringify(manifest, null, 2));
  for (const document of payload.documents) {
    archive[`documents/${document.id}.json`] = strToU8(JSON.stringify(document, null, 2));
    const versions = payload.versionsByDocument[document.id];
    if (versions && versions.length > 0) {
      archive[`versions/${document.id}.json`] = strToU8(JSON.stringify(versions, null, 2));
    }
  }
  if (payload.settings) {
    archive['settings.json'] = strToU8(JSON.stringify(payload.settings, null, 2));
  }
  return zipSync(archive);
}

export function parseFullBackupArchive(bytes: Uint8Array): ParsedFullBackup {
  let archive: Record<string, Uint8Array>;
  try {
    archive = unzipSync(bytes);
  } catch {
    throw new Error('备份文件不是有效的 ZIP 压缩包');
  }
  const manifestBytes = archive['manifest.json'];
  if (!manifestBytes) throw new Error('备份缺少 manifest.json');
  let manifest: Manifest;
  try {
    manifest = JSON.parse(strFromU8(manifestBytes)) as Manifest;
  } catch {
    throw new Error('备份 manifest 不是有效 JSON');
  }
  if (manifest.format !== FULL_BACKUP_FORMAT) throw new Error('不是野径工坊全量备份文件');
  if (manifest.version > FULL_BACKUP_VERSION) {
    throw new Error(`备份版本 ${manifest.version} 高于当前支持的 ${FULL_BACKUP_VERSION}`);
  }

  const warnings: string[] = [];
  const documents: FullBackupDocumentEntry[] = [];
  for (const [name, content] of Object.entries(archive)) {
    if (!name.startsWith('documents/') || !name.endsWith('.json')) continue;
    const id = name.slice('documents/'.length, -'.json'.length);
    try {
      const document = parseDocumentBackup(strFromU8(content));
      let versions: DocumentVersion[] | undefined;
      const versionsBytes = archive[`versions/${id}.json`];
      if (versionsBytes) {
        const raw = JSON.parse(strFromU8(versionsBytes)) as unknown;
        versions = parseVersionList(raw);
      }
      documents.push({ document, versions });
    } catch (error) {
      warnings.push(`${id}：${error instanceof Error ? error.message : '文档损坏'}`);
    }
  }
  if (documents.length === 0 && warnings.length === 0) {
    throw new Error('备份中没有文档');
  }

  let settings: Partial<AppSettings> | undefined;
  const settingsBytes = archive['settings.json'];
  if (settingsBytes) {
    try {
      settings = parseSettingsValue(JSON.parse(strFromU8(settingsBytes)) as unknown);
    } catch {
      warnings.push('设置文件损坏，已忽略');
    }
  }

  return {
    documents,
    settings,
    appVersion: manifest.appVersion,
    exportedAt: manifest.exportedAt,
    warnings,
  };
}

export function fullBackupFileName(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `trail-guardian-all-${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}.tgbackup`;
}
