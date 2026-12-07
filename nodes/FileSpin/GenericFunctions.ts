/**
 * Shared helpers for the FileSpin nodes.
 *
 * - `fileSpinRequest` calls the FileSpin API with the OAuth2 credential,
 *   retries 429 (rate limit) with backoff, and turns FileSpin errors into
 *   clear messages: 401 reconnect, 402 out of AI credits, 403 plan upgrade.
 * - `unwrap` returns the payload of FileSpin's `{status, data}` envelope.
 * - The share / file request body builders are plain functions so they can
 *   be unit tested (see test/).
 */

import {
  IDataObject,
  IExecuteFunctions,
  IHookFunctions,
  IHttpRequestOptions,
  ILoadOptionsFunctions,
  JsonObject,
  NodeApiError,
} from 'n8n-workflow';

type Ctx = IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions;

export async function fileSpinBaseUrl(ctx: Ctx): Promise<string> {
  const credentials = await ctx.getCredentials('fileSpinOAuth2Api');
  const domain = (credentials.domain as string) || 'app.filespin.io';
  return `https://${domain}/api/v1`;
}

export function cdnUrlFor(baseUrl: string): string {
  return baseUrl.includes('appdev') ? 'https://devcdn.filespin.io' : 'https://cdn.filespin.io';
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** HTTP status of an error thrown by n8n's request helpers. */
export function errorStatus(error: any): number | undefined {
  const raw = error?.httpCode ?? error?.statusCode ?? error?.httpStatusCode ??
    error?.response?.status ?? error?.cause?.response?.status ?? error?.response?.statusCode;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function errorBody(error: any): any {
  const body = error?.response?.body ?? error?.response?.data ?? error?.cause?.response?.data ?? error?.error;
  if (typeof body === 'string') {
    try { return JSON.parse(body); } catch (e) { return body; }
  }
  return body;
}

/** The best error text FileSpin sent. */
export function fileSpinErrorMessage(body: any): string {
  if (!body) return '';
  if (typeof body === 'string') return body;
  const err = body.error;
  if (err && typeof err === 'object') return body.message || err.message || err.debug_info || err.code || '';
  return body.message || body.error_message || err || body.detail || '';
}

/** Turn a FileSpin error into a message that says what to do. */
export function friendlyError(status: number | undefined, body: any): { message: string; description?: string } {
  const msg = fileSpinErrorMessage(body);
  switch (status) {
    case 401:
      return { message: 'FileSpin rejected the connection. Reconnect your FileSpin credential.', description: msg };
    case 402:
      return { message: 'Out of AI credits, or the FileSpin plan does not include this. Add credits or upgrade, then run again.', description: msg };
    case 403:
      if (body && typeof body === 'object' && body.error === 'plan_upgrade_required') {
        return { message: 'This needs a higher FileSpin plan. Upgrade the account, then run again.', description: msg };
      }
      return { message: `FileSpin says this account may not do this${msg ? `: ${msg}` : '.'}` };
    case 404:
      return { message: `Not found in FileSpin. Check the ID.${msg ? ` ${msg}` : ''}` };
    case 429:
      return { message: 'FileSpin rate limit reached. Try again in a minute, or turn on "Retry On Fail" for this node.', description: msg };
    default:
      return { message: msg ? `FileSpin: ${msg}` : `FileSpin request failed${status ? ` (${status})` : ''}` };
  }
}

/**
 * Call the FileSpin API. Retries a 429 up to `maxRetries` times, honouring
 * Retry-After (capped at 30 s), else 2 s, 4 s, 8 s.
 */
export async function fileSpinRequest(
  this: Ctx,
  options: IHttpRequestOptions,
  maxRetries = 3,
): Promise<any> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await this.helpers.httpRequestWithAuthentication.call(
        this, 'fileSpinOAuth2Api', options, { oauth2: { tokenType: 'Bearer' } } as any,
      );
    } catch (error: any) {
      const status = errorStatus(error);
      if (status === 429 && attempt < maxRetries) {
        const headers = error?.response?.headers || error?.cause?.response?.headers || {};
        const retryAfter = Number(headers['retry-after']);
        const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 30) * 1000 : 2000 * 2 ** attempt;
        await sleep(wait);
        continue;
      }
      const { message, description } = friendlyError(status, errorBody(error));
      throw new NodeApiError(this.getNode(), (error as JsonObject) || {}, {
        message,
        description,
        httpCode: status ? String(status) : undefined,
      });
    }
  }
}

/** Payload of FileSpin's `{status, data}` envelope, or the body itself. */
export function unwrap(body: any): any {
  if (body && typeof body === 'object' && !Array.isArray(body) && 'data' in body && 'status' in body) {
    return body.data;
  }
  return body;
}

/** Comma-separated text (or an array) as a clean list. */
export function toList(value: unknown): string[] {
  if (value === undefined || value === null || value === '') return [];
  const items = Array.isArray(value) ? value : String(value).split(',');
  return items.map((v) => String(v).trim()).filter(Boolean);
}

// ── Shares ─────────────────────────────────────────────────────────────

// The "Review & Approve" share template preset (saas-backend
// filespin/core/sharetemplate_presets.py). It watermarks previews AND
// downloads and turns clean resized downloads off. Watermarking previews
// alone would leak clean images: the default downloads still offer a clean
// 2000px image and fixed-size JPGs.
export const WATERMARK_PREVIEW = {
  image: { odi: { enabled: false }, odi_wm: { enabled: true } },
  video: ['720p-wm-video'],
  document: [],
};
export const WATERMARK_DOWNLOAD = {
  include_original: false,
  image: { odi: { enabled: false }, odi_wm: { enabled: true, formats: ['jpg', 'png'], scale: 20, placement: 'right-bottom' } },
  video: ['720p-wm-video'],
  document: [],
};
// "Release originals": clean previews; original and clean sizes downloadable.
export const CLEAN_PREVIEW = {
  image: { odi: { enabled: true }, odi_wm: { enabled: false } },
  video: ['720p-video'],
  document: [],
};
export const CLEAN_DOWNLOAD = {
  include_original: true,
  image: { odi: { enabled: true } },
  video: ['720p-video'],
  document: ['original'],
};

export interface ShareCreateInput {
  assetIds?: string;
  templateId?: string;
  title?: string;
  description?: string;
  watermark?: boolean;
  emailTo?: string;
  expiry?: string;
  password?: string;
  includeOriginal?: boolean;
  enableOdi?: boolean;
  videoTranscodes?: string;
  brandingPrimaryColor?: string;
  brandingBgColor?: string;
  brandingLogoAssetId?: string;
  allowFeedback?: boolean;
  allowApproval?: boolean;
}

/**
 * Body of PUT /assetshare. With a share template, settings the user left at
 * their defaults are not sent, so the backend fills them from the template.
 */
export function buildShareCreateBody(i: ShareCreateInput): IDataObject {
  const tpl = !!i.templateId;
  const body: IDataObject = {
    file_ids: toList(i.assetIds),
    title: i.title || '',
    description: i.description || '',
  };
  const access: IDataObject = {};
  if (i.expiry) access.expiry = i.expiry;
  else if (!tpl) access.expiry = 'MONTH';
  if (i.password) access.password = i.password;
  body.access_control = access;
  if (tpl) body.template_id = i.templateId;

  if (!tpl || i.allowFeedback) body.allow_feedback = !!i.allowFeedback;
  if (!tpl || i.allowApproval) body.allow_approval = !!i.allowApproval;

  if (i.watermark) {
    body.preview_options = WATERMARK_PREVIEW;
    body.download_options = WATERMARK_DOWNLOAD;
  } else {
    const videos = toList(i.videoTranscodes);
    const enableOdi = i.enableOdi === undefined ? true : !!i.enableOdi;
    // With a template, only override downloads when changed from the defaults.
    if (!tpl || i.includeOriginal || !enableOdi || videos.length) {
      body.download_options = {
        include_original: !!i.includeOriginal,
        image: { odi: { enabled: enableOdi } },
        video: videos,
        document: ['original'],
      };
    }
  }

  const emails = toList(i.emailTo);
  if (emails.length) body.email_to = emails;

  if (i.brandingPrimaryColor || i.brandingBgColor || i.brandingLogoAssetId) {
    const branding: IDataObject = {};
    if (i.brandingPrimaryColor) branding.primary_color = i.brandingPrimaryColor;
    if (i.brandingBgColor) branding.background_color = i.brandingBgColor;
    if (i.brandingLogoAssetId) {
      branding.logo_asset_id = i.brandingLogoAssetId;
      branding.logo_source = 'asset';
    }
    body.branding = branding;
  }
  return body;
}

export interface ShareUpdateInput {
  releaseOriginals?: boolean;
  watermark?: boolean;
  expiry?: string;
  title?: string;
  description?: string;
  password?: string;
  allowFeedback?: boolean;
  allowApproval?: boolean;
  addEmails?: string;
  close?: boolean;
}

/** Body of PATCH /assetshare/{id}. Only filled fields are sent. */
export function buildShareUpdateBody(i: ShareUpdateInput): IDataObject {
  const body: IDataObject = {};
  if (i.releaseOriginals) {
    body.preview_options = CLEAN_PREVIEW;
    body.download_options = CLEAN_DOWNLOAD;
  } else if (i.watermark) {
    body.preview_options = WATERMARK_PREVIEW;
    body.download_options = WATERMARK_DOWNLOAD;
  }
  // The backend wants YYYY-MM-DD; the share closes at the end of that day.
  if (i.expiry) body.expiry = String(i.expiry).slice(0, 10);
  if (i.title) body.title = i.title;
  if (i.description) body.description = i.description;
  if (i.password) body.password = i.password;
  if (i.allowFeedback !== undefined) body.allow_feedback = i.allowFeedback;
  if (i.allowApproval !== undefined) body.allow_approval = i.allowApproval;
  const emails = toList(i.addEmails);
  if (emails.length) body.add_emails = emails;
  if (i.close) body.close = true;
  return body;
}

/** Shares from POST /assetshares, each with its public `url` (baseURL + id). */
export function sharesWithUrls(response: any): { shares: IDataObject[]; baseURL: string; total: number } {
  const data = unwrap(response) || {};
  const baseURL = data.baseURL || '';
  const shares = (data.shares || []).map((s: IDataObject) => {
    const url = baseURL ? `${baseURL}${s.id}` : undefined;
    return { ...s, url, share_url: url };
  });
  return { shares, baseURL, total: data.shares_found ?? shares.length };
}

/** Exact title matches (case and outer spaces ignored), or all when `exact` is off. */
export function filterSharesByTitle(shares: IDataObject[], title: string, exact: boolean): IDataObject[] {
  const wanted = (title || '').trim().toLowerCase();
  if (!wanted || !exact) return shares;
  return shares.filter((s) => String(s.title || '').trim().toLowerCase() === wanted);
}

/** Flatten a single share (GET /assetshare/{id}). */
export function flattenShare(raw: any, baseURL: string): IDataObject {
  const share = unwrap(raw) || {};
  const assets: IDataObject[] = Array.isArray(share.assets) ? share.assets : [];
  const url = baseURL && share.id ? `${baseURL}${share.id}` : undefined;
  return {
    id: share.id,
    title: share.title,
    description: share.description,
    status: share.status,
    url,
    share_url: url,
    expiry_utc: share.expiry_utc,
    created_at: share.created_at,
    updated_at: share.updated_at,
    template_id: share.template_id,
    allow_feedback: share.allow_feedback,
    allow_approval: share.allow_approval,
    watermarked: !!share.preview_options?.image?.odi_wm?.enabled,
    include_original: !!share.download_options?.include_original,
    shared_with: share.shared_with || [],
    asset_ids: assets.map((a) => a.id).filter(Boolean),
    asset_count: assets.length,
    revision: share.revision,
    preview_options: share.preview_options,
    download_options: share.download_options,
  };
}

// ── File requests ──────────────────────────────────────────────────────

export interface FileRequestInput {
  title: string;
  presetId?: string;
  templateId?: string;
  message?: string;
  inviteEmails?: string;
  dueOn?: string;
  expiresInDays?: number;
  collectionId?: string;
  openLink?: boolean;
  verifyEmail?: boolean;
  accessCode?: string;
  reviewRequired?: boolean;
  brandingTemplateId?: string;
}

/** Body of POST /file_requests. Unset options are left to the backend. */
export function buildFileRequestBody(i: FileRequestInput): IDataObject {
  const body: IDataObject = { title: i.title };
  if (i.templateId) body.template_id = i.templateId;
  else if (i.presetId) body.preset_id = i.presetId;
  if (i.message) body.message = i.message;
  if (i.dueOn) body.due_on = String(i.dueOn).slice(0, 10);
  if (i.expiresInDays) body.expires_in_days = Number(i.expiresInDays);
  if (i.collectionId) body.destination_collection_id = String(i.collectionId);
  if (i.openLink !== undefined) body.open_link = i.openLink;
  else if (toList(i.inviteEmails).length) body.send_to_list = true;
  if (i.verifyEmail !== undefined) body.verify_email = i.verifyEmail;
  if (i.reviewRequired !== undefined) body.review_required = i.reviewRequired;
  if (i.accessCode) body.password = i.accessCode;
  if (i.brandingTemplateId) body.branding_template_id = i.brandingTemplateId;
  return body;
}

/** Flatten a file request (GET /file_requests/{id}). */
export function flattenFileRequest(fr: any): IDataObject {
  const files = fr?.counts?.files || {};
  const people = fr?.counts?.recipients || {};
  return {
    id: fr?.id,
    title: fr?.title,
    message: fr?.message ?? null,
    state: fr?.state,
    status: fr?.status,
    url: fr?.url,
    open_link_url: fr?.open_link_url || null,
    due_on: fr?.due_on || null,
    expires_at: fr?.expires_at,
    destination_collection_id: fr?.destination_collection_id || null,
    destination_collection_name: fr?.destination_collection_name || null,
    preset_id: fr?.preset_id || null,
    files_pending: files.pending || 0,
    files_approved: files.approved || 0,
    people_invited: people.invited || 0,
    people_uploaded: people.uploaded || 0,
    people_not_yet: people.not_yet || 0,
  };
}
