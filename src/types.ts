export type SupportedFileKind = 'pdf' | 'image' | 'docx' | 'spreadsheet' | 'text';

export type WorkspaceTab =
  | 'home'
  | 'database'
  | 'organization'
  | 'pengurus'
  | 'settings'
  | 'split'
  | 'documents';
export type SettingsSubTab =
  | 'profile'
  | 'access'
  | 'general'
  | 'export_import'
  | 'backup_reset';

export type AuthRole = 'superadmin' | 'operator' | 'admin' | 'ketua';

export interface AuthUser {
  id: string;
  username: string;
  role: AuthRole;
  fullName: string;
  jabatan: string;
  email: string;
  phone: string;
  organisasi: string;
  active: boolean;
  isDefaultPassword?: boolean;
  createdAt: number;
  updatedAt: number;
  lastLoginAt?: number;
}

export type PhoneFormatMode = 'original' | 'local_08' | 'intl_62' | 'intl_plus62';
export type NameCaseMode = 'original' | 'title' | 'upper';
export type FileNameStyle = 'underscore' | 'space' | 'upper_underscore';
export type GenderCode = 'L' | 'P' | '';
export type OrganizationLevel = 'DPD' | 'DPC' | 'DPRt' | 'Sayap' | 'Komunitas' | 'Lainnya';
export type OrganizationStatus = 'aktif' | 'pembentukan' | 'nonaktif';

export type MemberAttachmentKind = 'ktp' | 'kta' | 'spa' | 'video';

export interface ExtractedRecord {
  id: string;
  sourceFileId: string;
  sourceFileName: string;
  nama: string;
  nik: string;
  nomorAnggota: string;
  alamat: string;
  kecamatan: string;
  desaKelurahan: string;
  nomorTelepon: string;
  email: string;
  jenisKelamin?: GenderCode;
  pageStart: number;
  pageEnd: number;
  customFileName?: string;
  inputSource?: 'upload' | 'ktp_spa' | 'public_link';
  publicSubmissionId?: string;
  ktpFileUrl?: string;
  ktpFileName?: string;
  ktpMimeType?: string;
  ktaFileUrl?: string;
  ktaFileName?: string;
  ktaMimeType?: string;
  spaFileUrl?: string;
  spaFileName?: string;
  spaMimeType?: string;
  videoFileUrl?: string;
  videoFileName?: string;
  verified?: boolean;
  verifiedAt?: number;
}

export interface OrganizationItem {
  id: string;
  nama: string;
  tingkat: OrganizationLevel;
  kecamatan: string;
  desaKelurahan: string;
  alamatSekretariat: string;
  status: OrganizationStatus;
  catatan: string;
  createdAt: number;
}

export interface PengurusItem {
  id: string;
  organizationId: string;
  memberRecordId?: string;
  nama: string;
  nik: string;
  nomorAnggota: string;
  jabatan: string;
  jenisKelamin?: GenderCode;
  nomorTelepon: string;
  periode: string;
  createdAt: number;
}

export interface UploadedDocument {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: SupportedFileKind;
  pageCount: number;
  status: 'queued' | 'processing' | 'ready' | 'error';
  errorMessage?: string;
  documentSummary?: string;
  uploadedAt: number;
  /** File handle kept lazily so hundreds of files don't exhaust browser RAM */
  sourceFile?: File;
  /** Optional cached ArrayBuffer for active preview/splitting */
  arrayBuffer?: ArrayBuffer;
  /** Object URL for images */
  objectUrl?: string;
  /** Text preview for docx/spreadsheet/txt */
  textPreview?: string;
  /** Optional server-backed file URL (e.g. from public link or KTP+SPA upload) */
  remoteUrl?: string;
  isSample?: boolean;
}

export interface PublicPortalSettings {
  enabled: boolean;
  title: string;
  description: string;
}

export interface PublicSubmissionAttachmentDto {
  name: string;
  mimeType: string;
  size: number;
  url: string;
}

export interface PublicSubmissionDto {
  id: string;
  source: 'public_link' | 'admin_ktp_spa';
  createdAt: number;
  documentSummary: string;
  record: {
    nama: string;
    nik: string;
    nomorAnggota: string;
    alamat: string;
    kecamatan: string;
    desaKelurahan: string;
    nomorTelepon: string;
    email: string;
    pageStart: number;
    pageEnd: number;
  };
  ktp?: PublicSubmissionAttachmentDto;
  spa?: PublicSubmissionAttachmentDto;
  video?: PublicSubmissionAttachmentDto;
}

export interface SplitSegment {
  id: string;
  sourceFileId: string;
  sourceFileName: string;
  label: string;
  extractedName: string;
  fileName: string;
  pages: number[]; // 1-indexed sorted unique page numbers
}

export type ThemeMode = 'auto' | 'dark' | 'light';

export interface ExportOptions {
  phoneFormat: PhoneFormatMode;
  nameCase: NameCaseMode;
  fileNameStyle: FileNameStyle;
  fileNamePrefix: string;
  includeNik: boolean;
  includeNomorAnggota: boolean;
  includeKecamatan: boolean;
  includeDesaKelurahan: boolean;
  includeEmail: boolean;
  includeSourcePage: boolean;
  sheetName: string;
  themeMode: ThemeMode;
}

export interface ExtractApiResponse {
  documentSummary: string;
  pageCount: number;
  extractedTextPreview?: string;
  records: Array<{
    nama: string;
    nik?: string;
    nomorAnggota?: string;
    alamat: string;
    kecamatan?: string;
    desaKelurahan?: string;
    nomorTelepon: string;
    email?: string;
    pageStart: number;
    pageEnd: number;
  }>;
}
