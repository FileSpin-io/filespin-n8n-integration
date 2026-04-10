/**
 * FileSpin n8n Community Node
 * ============================
 *
 * Full-featured DAM node with all operations matching
 * the Make.com and Zapier integrations, including Addon operations.
 *
 * Uses n8n's declarative-style routing for clean HTTP calls.
 */

import {
  IExecuteFunctions,
  INodeExecutionData,
  INodeType,
  INodeTypeDescription,
} from 'n8n-workflow';

/**
 * Build a multipart/form-data body from fields without external dependencies.
 * Returns { body: Buffer, contentType: string }.
 */
function buildMultipart(fields: Array<{ name: string; value: Buffer | string; filename?: string; contentType?: string }>): { body: Buffer; contentType: string } {
  const boundary = '----n8nFileSpin' + Date.now().toString(36);
  const parts: Buffer[] = [];
  for (const field of fields) {
    let header = `--${boundary}\r\nContent-Disposition: form-data; name="${field.name}"`;
    if (field.filename) header += `; filename="${field.filename}"`;
    header += '\r\n';
    if (field.contentType) header += `Content-Type: ${field.contentType}\r\n`;
    header += '\r\n';
    parts.push(Buffer.from(header));
    parts.push(Buffer.isBuffer(field.value) ? field.value : Buffer.from(field.value));
    parts.push(Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

// Marketplace presets (same as Make.com and Zapier)
const PRESETS: Record<string, { w: number; h: number; fmt: string }> = {
  amazon:         { w: 1600, h: 1600, fmt: 'png' },
  shopify:        { w: 2048, h: 2048, fmt: 'webp' },
  instagram_feed: { w: 1080, h: 1080, fmt: 'jpg' },
  instagram_story:{ w: 1080, h: 1920, fmt: 'jpg' },
  walmart:        { w: 2000, h: 2000, fmt: 'png' },
  d2c:            { w: 1920, h: 1080, fmt: 'webp' },
  facebook:       { w: 1200, h: 630,  fmt: 'jpg' },
  twitter:        { w: 1600, h: 900,  fmt: 'jpg' },
};

// Social media platform specs for Social Media Kit
const SOCIAL_PLATFORMS: Record<string, { w: number; h: number; label: string }> = {
  instagram_feed:    { w: 1080, h: 1080, label: 'Instagram Feed' },
  instagram_story:   { w: 1080, h: 1920, label: 'Instagram Story' },
  facebook_post:     { w: 1200, h: 630,  label: 'Facebook Post' },
  facebook_cover:    { w: 1640, h: 924,  label: 'Facebook Cover' },
  twitter_post:      { w: 1600, h: 900,  label: 'Twitter/X Post' },
  linkedin_post:     { w: 1200, h: 627,  label: 'LinkedIn Post' },
  youtube_thumbnail: { w: 1280, h: 720,  label: 'YouTube Thumbnail' },
  pinterest_pin:     { w: 1000, h: 1500, label: 'Pinterest Pin' },
};

export class FileSpin implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'FileSpin',
    name: 'fileSpin',
    icon: 'file:filespin.svg',
    group: ['transform'],
    version: 1,
    subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
    description: 'Upload, tag, resize, and share digital assets with FileSpin DAM',
    defaults: { name: 'FileSpin' },
    inputs: ['main'],
    outputs: ['main'],
    credentials: [
      {
        name: 'fileSpinOAuth2Api',
        required: true,
      },
    ],
    properties: [
      // ── Resource selector ──
      {
        displayName: 'Resource',
        name: 'resource',
        type: 'options',
        noDataExpression: true,
        options: [
          { name: 'Asset',      value: 'asset' },
          { name: 'Addon',      value: 'addon' },
          { name: 'Collection', value: 'collection' },
          { name: 'Share',      value: 'share' },
        ],
        default: 'asset',
      },

      // ── Asset operations ──
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['asset'] } },
        options: [
          { name: 'Upload from URL',          value: 'uploadFromUrl',          description: 'Import a file from any public URL', action: 'Upload asset from URL' },
          { name: 'Upload File',              value: 'uploadFile',             description: 'Upload a file directly', action: 'Upload asset file' },
          { name: 'Get Info',                 value: 'getInfo',                description: 'Get complete asset details', action: 'Get asset info' },
          { name: 'Update Metadata',          value: 'updateMetadata',         description: 'Add/update custom metadata', action: 'Update asset metadata' },
          { name: 'Generate Marketplace Image', value: 'generateMarketplace', description: 'Get CDN URL for resized image', action: 'Generate marketplace image' },
          { name: 'Generate Social Media Kit', value: 'generateSocialKit',   description: 'Get CDN URLs for all social platforms at once', action: 'Generate social media kit' },
          { name: 'Get Download Link',        value: 'getDownloadLink',        description: 'Generate a signed download URL', action: 'Get download link' },
          { name: 'Search',                   value: 'search',                 description: 'Search for assets', action: 'Search assets' },
        ],
        default: 'uploadFromUrl',
      },

      // ── Addon operations ──
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['addon'] } },
        options: [
          { name: 'Remove Background',     value: 'removeBackground',    description: 'Remove background from an image', action: 'Remove background' },
          { name: 'Index Faces',            value: 'indexFaces',           description: 'Detect and index faces in an image', action: 'Index faces' },
          { name: 'Get Face Index Status',  value: 'getFaceIndexStatus',   description: 'Check face indexing status', action: 'Get face index status' },
          { name: 'Get Auto Tags',          value: 'getAutoTags',          description: 'Retrieve ML-generated auto-tags', action: 'Get auto tags' },
          { name: 'Search by Face',         value: 'searchByFace',          description: 'Find matching faces across indexed assets', action: 'Search by face' },
        ],
        default: 'removeBackground',
      },

      // ── Collection operations ──
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['collection'] } },
        options: [
          { name: 'Create',       value: 'create',       description: 'Create a new collection', action: 'Create collection' },
          { name: 'Add Assets',   value: 'addAssets',     description: 'Add assets to a collection', action: 'Add to collection' },
          { name: 'Find',         value: 'find',          description: 'Search for a collection', action: 'Find collection' },
        ],
        default: 'create',
      },

      // ── Share operations ──
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: { show: { resource: ['share'] } },
        options: [
          { name: 'Create Share Page', value: 'createSharePage', description: 'Create a branded share page', action: 'Create share page' },
        ],
        default: 'createSharePage',
      },

      // ============================================================
      //  INPUT FIELDS — one block per operation
      // ============================================================

      // --- Upload from URL ---
      {
        displayName: 'Source URL',
        name: 'url',
        type: 'string',
        default: '',
        required: true,
        displayOptions: { show: { resource: ['asset'], operation: ['uploadFromUrl'] } },
        description: 'Public URL of the file to import',
      },
      {
        displayName: 'Filename',
        name: 'filename',
        type: 'string',
        default: '',
        required: true,
        displayOptions: { show: { resource: ['asset'], operation: ['uploadFromUrl'] } },
        description: 'Name for the file in FileSpin (e.g. product-photo.jpg)',
      },
      {
        displayName: 'SKU',
        name: 'sku',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['asset'], operation: ['uploadFromUrl'] } },
        description: 'Product SKU or identifier (optional metadata tag)',
      },
      {
        displayName: 'Category',
        name: 'category',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['asset'], operation: ['uploadFromUrl'] } },
        description: 'Product category (optional metadata tag)',
      },
      {
        displayName: 'Season',
        name: 'season',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['asset'], operation: ['uploadFromUrl'] } },
        description: 'Season or collection (optional metadata tag)',
      },
      {
        displayName: 'Custom Tags (JSON)',
        name: 'customTags',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['asset'], operation: ['uploadFromUrl'] } },
        description: 'Additional metadata as JSON object, e.g., {"brand":"Nike","color":"Blue"}. Merged with fields above.',
      },

      // --- Upload File ---
      {
        displayName: 'File (Binary Property)',
        name: 'uploadBinaryProperty',
        type: 'string',
        default: 'data',
        required: true,
        displayOptions: { show: { resource: ['asset'], operation: ['uploadFile'] } },
        description: 'Name of the binary property containing the file to upload. Map from a previous node (e.g., HTTP Request, Google Drive).',
      },
      {
        displayName: 'Filename',
        name: 'uploadFilename',
        type: 'string',
        default: '',
        required: true,
        displayOptions: { show: { resource: ['asset'], operation: ['uploadFile'] } },
        description: 'Name for the file including extension (e.g. product-hero.jpg)',
      },

      // --- Get Info / Update Metadata / Marketplace / Download / Delete ---
      {
        displayName: 'Asset ID',
        name: 'assetId',
        type: 'string',
        default: '',
        required: true,
        displayOptions: {
          show: {
            resource: ['asset'],
            operation: ['getInfo', 'updateMetadata', 'generateMarketplace', 'getDownloadLink'],
          },
        },
        description: 'The 32-character asset ID',
      },

      // --- Update Metadata fields ---
      {
        displayName: 'Update Mode',
        name: 'mode',
        type: 'options',
        options: [
          { name: 'Append (recommended)', value: 'APPEND' },
          { name: 'Replace All',          value: 'REPLACE' },
        ],
        default: 'APPEND',
        displayOptions: { show: { resource: ['asset'], operation: ['updateMetadata'] } },
        description: 'APPEND adds/updates only specified fields. REPLACE overwrites all custom data.',
      },
      {
        displayName: 'Metadata Fields',
        name: 'metadataFields',
        type: 'fixedCollection',
        typeOptions: { multipleValues: true },
        default: {},
        displayOptions: { show: { resource: ['asset'], operation: ['updateMetadata'] } },
        description: 'Key-value pairs of metadata to set',
        options: [
          {
            name: 'field',
            displayName: 'Field',
            values: [
              { displayName: 'Key',   name: 'key',   type: 'string', default: '' },
              { displayName: 'Value', name: 'value', type: 'string', default: '' },
            ],
          },
        ],
      },
      {
        displayName: 'Additional Fields (JSON)',
        name: 'customJson',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['asset'], operation: ['updateMetadata'] } },
        description: 'Extra fields as a JSON object, e.g., {"campaign":"summer","priority":"high"}. Merged with the fields above.',
      },

      // --- Generate Marketplace Image ---
      {
        displayName: 'Marketplace Preset',
        name: 'preset',
        type: 'options',
        options: [
          { name: 'Amazon (1600x1600 PNG)',        value: 'amazon' },
          { name: 'Shopify (2048x2048 WebP)',      value: 'shopify' },
          { name: 'Instagram Feed (1080x1080 JPG)', value: 'instagram_feed' },
          { name: 'Instagram Story (1080x1920 JPG)', value: 'instagram_story' },
          { name: 'Walmart (2000x2000 PNG)',        value: 'walmart' },
          { name: 'D2C Website (1920x1080 WebP)',   value: 'd2c' },
          { name: 'Facebook Post (1200x630 JPG)',   value: 'facebook' },
          { name: 'Twitter/X (1600x900 JPG)',       value: 'twitter' },
          { name: 'Custom',                         value: 'custom' },
        ],
        default: 'shopify',
        displayOptions: { show: { resource: ['asset'], operation: ['generateMarketplace'] } },
      },
      {
        displayName: 'Width (px)',
        name: 'width',
        type: 'number',
        default: 1080,
        displayOptions: { show: { resource: ['asset'], operation: ['generateMarketplace'], preset: ['custom'] } },
      },
      {
        displayName: 'Height (px)',
        name: 'height',
        type: 'number',
        default: 1080,
        displayOptions: { show: { resource: ['asset'], operation: ['generateMarketplace'], preset: ['custom'] } },
      },
      {
        displayName: 'Format',
        name: 'format',
        type: 'options',
        options: [
          { name: 'JPEG', value: 'jpg' },
          { name: 'PNG',  value: 'png' },
          { name: 'WebP', value: 'webp' },
        ],
        default: 'jpg',
        displayOptions: { show: { resource: ['asset'], operation: ['generateMarketplace'], preset: ['custom'] } },
      },

      // --- Generate Social Media Kit ---
      {
        displayName: 'Asset ID',
        name: 'socialKitAssetId',
        type: 'string',
        default: '',
        required: true,
        displayOptions: { show: { resource: ['asset'], operation: ['generateSocialKit'] } },
        description: 'The 32-character asset ID of the source image',
      },
      {
        displayName: 'Output Format',
        name: 'socialKitFormat',
        type: 'options',
        options: [
          { name: 'JPEG (recommended)', value: 'jpg' },
          { name: 'PNG',  value: 'png' },
          { name: 'WebP', value: 'webp' },
        ],
        default: 'jpg',
        displayOptions: { show: { resource: ['asset'], operation: ['generateSocialKit'] } },
        description: 'Image format for all variants. JPEG recommended for social media.',
      },

      // --- Get Download Link ---
      {
        displayName: 'Version Key',
        name: 'key',
        type: 'string',
        default: 'original',
        displayOptions: { show: { resource: ['asset'], operation: ['getDownloadLink'] } },
      },
      {
        displayName: 'Delivery Mode',
        name: 'delivery',
        type: 'options',
        options: [
          { name: 'Download', value: 'download' },
          { name: 'Display (inline)', value: 'display' },
        ],
        default: 'download',
        displayOptions: { show: { resource: ['asset'], operation: ['getDownloadLink'] } },
      },

      // --- Search ---
      {
        displayName: 'Keyword',
        name: 'keyword',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['asset'], operation: ['search'] } },
        description: 'Full-text search query. Use OR/AND between words (e.g. "cat OR dog"). Max 40 words.',
      },
      {
        displayName: 'File Name',
        name: 'fileName',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['asset'], operation: ['search'] } },
        description: 'Filter by file name. Wildcard * allowed (e.g. "hero*"). Use OR for multiple.',
      },
      {
        displayName: 'Content Type',
        name: 'contentType',
        type: 'options',
        options: [
          { name: 'All Types',          value: '' },
          { name: 'Images',             value: 'image*' },
          { name: 'Videos',             value: 'video*' },
          { name: 'Audio',              value: 'audio*' },
          { name: 'PDFs',               value: 'application/pdf' },
          { name: 'Images & Videos',    value: 'image* OR video*' },
        ],
        default: '',
        displayOptions: { show: { resource: ['asset'], operation: ['search'] } },
      },
      {
        displayName: 'Uploaded After',
        name: 'uploadTimeStart',
        type: 'dateTime',
        default: '',
        displayOptions: { show: { resource: ['asset'], operation: ['search'] } },
        description: 'Filter assets uploaded on or after this date/time (ISO 8601 UTC)',
      },
      {
        displayName: 'Uploaded Before',
        name: 'uploadTimeEnd',
        type: 'dateTime',
        default: '',
        displayOptions: { show: { resource: ['asset'], operation: ['search'] } },
        description: 'Filter assets uploaded on or before this date/time (ISO 8601 UTC)',
      },
      {
        displayName: 'Sort By',
        name: 'sortBy',
        type: 'options',
        options: [
          { name: 'Newest First',    value: 'upload_time_range_DESC' },
          { name: 'Oldest First',    value: 'upload_time_range_ASC' },
          { name: 'Largest First',   value: 'file_size_range_DESC' },
          { name: 'Smallest First',  value: 'file_size_range_ASC' },
          { name: 'File Name A-Z',   value: 'file_name_ASC' },
          { name: 'File Name Z-A',   value: 'file_name_DESC' },
        ],
        default: 'upload_time_range_DESC',
        displayOptions: { show: { resource: ['asset'], operation: ['search'] } },
      },
      {
        displayName: 'Max Results',
        name: 'limit',
        type: 'number',
        default: 30,
        displayOptions: { show: { resource: ['asset'], operation: ['search'] } },
        description: 'Results per page, 1-30 (default: 30)',
      },
      {
        displayName: 'Schema ID',
        name: 'schemaId',
        type: 'number',
        default: 0,
        displayOptions: { show: { resource: ['asset'], operation: ['search'] } },
        description: 'Data schema ID to filter by. Only assets with this schema will be returned. Leave 0 to skip.',
      },
      {
        displayName: 'Schema Fields (JSON)',
        name: 'schemaCriteria',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['asset'], operation: ['search'] } },
        description: 'JSON object of field-value pairs to match, e.g., {"status":"approved","campaign":"summer-2024"}',
      },

      // --- Create Collection ---
      {
        displayName: 'Collection Name',
        name: 'collectionName',
        type: 'string',
        default: '',
        required: true,
        displayOptions: { show: { resource: ['collection'], operation: ['create'] } },
      },
      {
        displayName: 'Description',
        name: 'collectionDescription',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['collection'], operation: ['create'] } },
      },
      {
        displayName: 'Asset IDs',
        name: 'assetIds',
        type: 'string',
        default: '',
        description: 'Comma-separated asset IDs to add',
        required: true,
        displayOptions: { show: { resource: ['collection'], operation: ['addAssets'] } },
      },
      {
        displayName: 'Enable Group Access',
        name: 'groupAccess',
        type: 'boolean',
        default: false,
        displayOptions: { show: { resource: ['collection'], operation: ['create'] } },
        description: 'Allow other users in your group to add/remove assets from this collection',
      },

      // --- Add to Collection ---
      {
        displayName: 'Collection ID',
        name: 'collectionId',
        type: 'string',
        default: '',
        required: true,
        displayOptions: { show: { resource: ['collection'], operation: ['addAssets'] } },
      },

      // --- Find Collection ---
      {
        displayName: 'Collection Name',
        name: 'collectionKeyword',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['collection'], operation: ['find'] } },
        description: 'Search by collection name or description',
      },
      {
        displayName: 'Max Results',
        name: 'collectionLimit',
        type: 'number',
        default: 10,
        displayOptions: { show: { resource: ['collection'], operation: ['find'] } },
        description: 'Maximum number of results to return (1-30)',
      },

      // --- Create Share Page ---
      {
        displayName: 'Asset IDs',
        name: 'shareAssetIds',
        type: 'string',
        default: '',
        required: true,
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
        description: 'Comma-separated asset IDs to share',
      },
      {
        displayName: 'Page Title',
        name: 'shareTitle',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
      },
      {
        displayName: 'Email To',
        name: 'shareEmailTo',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
        description: 'Comma-separated email addresses to notify',
      },
      {
        displayName: 'Link Expiry',
        name: 'shareExpiry',
        type: 'options',
        options: [
          { name: '1 Day',   value: 'DAY' },
          { name: '1 Week',  value: 'WEEK' },
          { name: '1 Month', value: 'MONTH' },
          { name: '1 Year',  value: 'YEAR' },
          { name: 'Never',   value: 'MAX' },
        ],
        default: 'WEEK',
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
      },
      {
        displayName: 'Description',
        name: 'shareDescription',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
        description: 'Optional description for the share page',
      },
      {
        displayName: 'Password',
        name: 'sharePassword',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
        description: 'Optional password to protect the share page',
      },
      {
        displayName: 'Allow Original Download',
        name: 'shareIncludeOriginal',
        type: 'boolean',
        default: false,
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
        description: 'Allow recipients to download the original high-resolution files',
      },
      {
        displayName: 'Enable On-Demand Resizing',
        name: 'shareEnableOdi',
        type: 'boolean',
        default: true,
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
        description: 'Allow recipients to download custom-sized image versions (social media presets, custom dimensions)',
      },
      {
        displayName: 'Video Download Options',
        name: 'shareVideoTranscodes',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
        description: 'Comma-separated video presets: 480p-video, 720p-video, 1080p-video (leave empty for no video downloads)',
      },
      {
        displayName: 'Primary Color',
        name: 'shareBrandingPrimaryColor',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
        description: 'Hex color for primary theme (e.g. #1a73e8)',
      },
      {
        displayName: 'Background Color',
        name: 'shareBrandingBgColor',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
        description: 'Hex color for page background (e.g. #ffffff)',
      },
      {
        displayName: 'Logo Asset ID',
        name: 'shareBrandingLogoAssetId',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
        description: 'FileSpin asset ID of the logo image to display on the share page',
      },
      {
        displayName: 'Enable Comments',
        name: 'shareAllowFeedback',
        type: 'boolean',
        default: false,
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
        description: 'Allow recipients to leave comments on assets',
      },
      {
        displayName: 'Enable Approval Workflow',
        name: 'shareAllowApproval',
        type: 'boolean',
        default: false,
        displayOptions: { show: { resource: ['share'], operation: ['createSharePage'] } },
        description: 'Allow recipients to approve or reject individual assets',
      },

      // --- Addon: Asset ID (shared by most addon operations, except searchByFace which uses binary input) ---
      {
        displayName: 'Asset ID',
        name: 'addonAssetId',
        type: 'string',
        default: '',
        required: true,
        displayOptions: {
          show: {
            resource: ['addon'],
            operation: ['removeBackground', 'indexFaces', 'getFaceIndexStatus', 'getAutoTags'],
          },
        },
        description: 'The 32-character asset ID of the image',
      },

      // --- Addon: Remove Background — save as new asset (for Recipe 2 / automation) ---
      {
        displayName: 'Save Result As',
        name: 'bgSaveResultAs',
        type: 'options',
        options: [
          { name: 'New Asset (returns new_asset_id for next steps)', value: 'add_new_asset' },
          { name: 'Return image only (no new asset)', value: 'return_image' },
        ],
        default: 'add_new_asset',
        displayOptions: { show: { resource: ['addon'], operation: ['removeBackground'] } },
        description: 'New Asset creates a separate bg-removed asset and returns new_asset_id for workflows',
      },
      {
        displayName: 'Inherit Metadata',
        name: 'bgInheritMetadata',
        type: 'boolean',
        default: true,
        displayOptions: { show: { resource: ['addon'], operation: ['removeBackground'], bgSaveResultAs: ['add_new_asset'] } },
        description: 'Copy metadata (SKU, category, etc.) from the original to the new asset',
      },

      // --- Addon: Search by Face ---
      {
        displayName: 'Face Image (Binary Property)',
        name: 'faceSearchBinaryProperty',
        type: 'string',
        default: 'data',
        required: true,
        displayOptions: { show: { resource: ['addon'], operation: ['searchByFace'] } },
        description: 'Name of the binary property containing the face image. Use an HTTP Request node to download the image first.',
      },
      {
        displayName: 'Strictness',
        name: 'faceSearchStrictness',
        type: 'number',
        default: 9.9,
        displayOptions: { show: { resource: ['addon'], operation: ['searchByFace'] } },
        description: 'Matching strictness from 0 (loose) to 10 (exact). Higher = fewer but more accurate matches.',
      },
      {
        displayName: 'Include Asset Details',
        name: 'faceSearchExtended',
        type: 'boolean',
        default: false,
        displayOptions: { show: { resource: ['addon'], operation: ['searchByFace'] } },
        description: 'If true, return full asset data for each match (not just IDs)',
      },
      {
        displayName: 'Metadata Filters (JSON)',
        name: 'faceSearchFilters',
        type: 'string',
        default: '',
        displayOptions: { show: { resource: ['addon'], operation: ['searchByFace'] } },
        description: 'Optional JSON string of metadata field filters. Fields are ANDed, space-separated values are ORed.',
      },
      {
        displayName: 'Results Per Page',
        name: 'faceSearchLimit',
        type: 'number',
        default: 30,
        displayOptions: { show: { resource: ['addon'], operation: ['searchByFace'] } },
        description: 'Number of results per page (1-30)',
      },

      // --- Addon: Index Faces ---
      {
        displayName: 'Update Asset Metadata',
        name: 'frUpdateMetadata',
        type: 'boolean',
        default: true,
        displayOptions: { show: { resource: ['addon'], operation: ['indexFaces'] } },
        description: 'Update asset metadata with face recognition data (_filespin_fr_count)',
      },
    ],
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const returnData: INodeExecutionData[] = [];

    const credentials = await this.getCredentials('fileSpinOAuth2Api');
    const domain = (credentials.domain as string) || 'appdev.filespin.io';
    const baseUrl = `https://${domain}/api/v1`;
    const cdnUrl = domain.includes('appdev') ? 'https://devcdn.filespin.io' : 'https://cdn.filespin.io';

    // Force Bearer token in Authorization header (not query param)
    const oAuth2Options = { tokenType: 'Bearer' };

    for (let i = 0; i < items.length; i++) {
      const resource  = this.getNodeParameter('resource', i) as string;
      const operation = this.getNodeParameter('operation', i) as string;

      let responseData: any;

      // ─── ASSET operations ───
      if (resource === 'asset') {

        if (operation === 'uploadFromUrl') {
          const url      = this.getNodeParameter('url', i) as string;
          const filename = this.getNodeParameter('filename', i) as string;
          const sku      = this.getNodeParameter('sku', i, '') as string;
          const category = this.getNodeParameter('category', i, '') as string;
          const season   = this.getNodeParameter('season', i, '') as string;
          const customTagsStr = this.getNodeParameter('customTags', i, '') as string;

          // Build metadata object from optional fields
          const data: Record<string, string> = {};
          if (sku) data.sku = sku;
          if (category) data.category = category;
          if (season) data.season = season;
          if (customTagsStr) {
            try {
              const customObj = JSON.parse(customTagsStr);
              Object.assign(data, customObj);
            } catch (e) {
              // ignore invalid JSON
            }
          }

          const body: Record<string, unknown> = { name: filename, key: url };
          if (Object.keys(data).length > 0) body.data = data;

          responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'POST',
            url: `${baseUrl}/assets/new/content/original/external`,
            body,
            json: true,
          }, { oauth2: oAuth2Options });
        }

        else if (operation === 'uploadFile') {
          const binaryProperty = this.getNodeParameter('uploadBinaryProperty', i) as string;
          const filename = this.getNodeParameter('uploadFilename', i) as string;

          const binaryData = this.helpers.assertBinaryData(i, binaryProperty);
          const dataBuffer = await this.helpers.getBinaryDataBuffer(i, binaryProperty);

          const upload = buildMultipart([{
            name: 'file',
            value: dataBuffer,
            filename: filename || binaryData.fileName || 'upload',
            contentType: binaryData.mimeType || 'application/octet-stream',
          }]);

          responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'POST',
            url: `${baseUrl}/assets/new/content/original/upload`,
            body: upload.body,
            headers: { 'Content-Type': upload.contentType },
          }, { oauth2: oAuth2Options });
        }

        else if (operation === 'getInfo') {
          const assetId = this.getNodeParameter('assetId', i) as string;
          responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'GET',
            url: `${baseUrl}/assets/${assetId}/data`,
            json: true,
          }, { oauth2: oAuth2Options });
        }

        else if (operation === 'updateMetadata') {
          const assetId = this.getNodeParameter('assetId', i) as string;
          const mode    = this.getNodeParameter('mode', i) as string;
          const fields  = this.getNodeParameter('metadataFields', i) as { field: Array<{ key: string; value: string }> };
          const customJsonStr = this.getNodeParameter('customJson', i, '') as string;

          const data: Record<string, string> = {};
          if (fields.field) {
            for (const f of fields.field) {
              if (f.key) data[f.key] = f.value;
            }
          }
          // Merge additional JSON fields
          if (customJsonStr) {
            try {
              const customObj = JSON.parse(customJsonStr);
              Object.assign(data, customObj);
            } catch (e) {
              // ignore invalid JSON
            }
          }

          responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'POST',
            url: `${baseUrl}/assets/${assetId}/data/update`,
            body: { mode, data },
            json: true,
          }, { oauth2: oAuth2Options });
          responseData = { status: 200, message: responseData, assetId };
        }

        else if (operation === 'generateMarketplace') {
          const assetId = this.getNodeParameter('assetId', i) as string;
          const preset  = this.getNodeParameter('preset', i) as string;

          // Verify asset exists
          const assetData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'GET',
            url: `${baseUrl}/assets/${assetId}/data`,
            json: true,
          }, { oauth2: oAuth2Options });

          let w: number, h: number, fmt: string;
          if (preset !== 'custom' && PRESETS[preset]) {
            w = PRESETS[preset].w;
            h = PRESETS[preset].h;
            fmt = PRESETS[preset].fmt;
          } else {
            w   = this.getNodeParameter('width', i, 1080) as number;
            h   = this.getNodeParameter('height', i, 1080) as number;
            fmt = this.getNodeParameter('format', i, 'jpg') as string;
          }

          responseData = {
            url: `${cdnUrl}/api/v1/assets/${assetId}/conversions?resize=${w},${h}&format=${fmt}`,
            preset,
            assetId,
            assetName: assetData.name,
            assetStatus: assetData.status,
          };
        }

        else if (operation === 'generateSocialKit') {
          const assetId = this.getNodeParameter('socialKitAssetId', i) as string;
          const fmt     = this.getNodeParameter('socialKitFormat', i, 'jpg') as string;

          // Verify asset exists and get name/status
          const assetData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'GET',
            url: `${baseUrl}/assets/${assetId}/data`,
            json: true,
          }, { oauth2: oAuth2Options }) as Record<string, unknown>;

          // Build CDN URLs matching Make.com output field names (camelCase)
          responseData = {
            assetId,
            assetName: assetData.name || '',
            assetStatus: assetData.status || '',
            instagramFeedUrl:    `${cdnUrl}/api/v1/assets/${assetId}/conversions?resize=1080,1080&format=${fmt}`,
            instagramStoryUrl:   `${cdnUrl}/api/v1/assets/${assetId}/conversions?resize=1080,1920&format=${fmt}`,
            facebookPostUrl:     `${cdnUrl}/api/v1/assets/${assetId}/conversions?resize=1200,630&format=${fmt}`,
            facebookCoverUrl:    `${cdnUrl}/api/v1/assets/${assetId}/conversions?resize=1640,924&format=${fmt}`,
            twitterPostUrl:      `${cdnUrl}/api/v1/assets/${assetId}/conversions?resize=1600,900&format=${fmt}`,
            linkedinPostUrl:     `${cdnUrl}/api/v1/assets/${assetId}/conversions?resize=1200,627&format=${fmt}`,
            youtubeThumbnailUrl: `${cdnUrl}/api/v1/assets/${assetId}/conversions?resize=1280,720&format=${fmt}`,
            pinterestPinUrl:     `${cdnUrl}/api/v1/assets/${assetId}/conversions?resize=1000,1500&format=${fmt}`,
          };
        }

        else if (operation === 'getDownloadLink') {
          const assetId  = this.getNodeParameter('assetId', i) as string;
          const key      = this.getNodeParameter('key', i) as string;
          const delivery = this.getNodeParameter('delivery', i) as string;
          // API returns plain text URL, not JSON
          const urlString = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'GET',
            url: `${baseUrl}/assets/${assetId}/get_link`,
            qs: { key, delivery },
            json: false,
          }, { oauth2: oAuth2Options }) as string;
          responseData = { url: (typeof urlString === 'string' ? urlString.trim() : String(urlString)), assetId, key };
        }

        else if (operation === 'search') {
          const keyword        = this.getNodeParameter('keyword', i, '') as string;
          const fileName       = this.getNodeParameter('fileName', i, '') as string;
          const contentType    = this.getNodeParameter('contentType', i, '') as string;
          const uploadTimeStart = this.getNodeParameter('uploadTimeStart', i, '') as string;
          const uploadTimeEnd  = this.getNodeParameter('uploadTimeEnd', i, '') as string;
          const sortBy         = this.getNodeParameter('sortBy', i, 'upload_time_range_DESC') as string;
          const limit          = this.getNodeParameter('limit', i, 30) as number;
          const schemaId       = this.getNodeParameter('schemaId', i, 0) as number;
          const schemaCriteriaStr = this.getNodeParameter('schemaCriteria', i, '') as string;

          const body: Record<string, unknown> = { limit_per_page: limit };
          if (keyword) body.keyword = keyword;
          if (fileName) body.file_name = fileName;
          if (contentType) body.content_type = contentType;
          if (sortBy) body.sort_by = [sortBy];

          // Date range filter (API expects upload_time_range, not date_range)
          if (uploadTimeStart || uploadTimeEnd) {
            const uploadTimeRange: Record<string, string> = {};
            if (uploadTimeStart) uploadTimeRange.start = uploadTimeStart;
            if (uploadTimeEnd) uploadTimeRange.end = uploadTimeEnd;
            body.upload_time_range = uploadTimeRange;
          }

          // Schema criteria
          if (schemaId && schemaId > 0) {
            const schemaCriteria: Record<string, unknown> = { data_schema_id: schemaId };
            if (schemaCriteriaStr) {
              try {
                schemaCriteria.fields = JSON.parse(schemaCriteriaStr);
              } catch (e) {
                // ignore invalid JSON
              }
            }
            body.schema_criteria = schemaCriteria;
          } else if (schemaCriteriaStr) {
            try {
              body.schema_criteria = { fields: JSON.parse(schemaCriteriaStr) };
            } catch (e) {
              // ignore invalid JSON
            }
          }

          responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'POST',
            url: `${baseUrl}/assets/search`,
            body,
            json: true,
          }, { oauth2: oAuth2Options });
        }

      }

      // ─── COLLECTION operations ───
      else if (resource === 'collection') {

        if (operation === 'create') {
          const name  = this.getNodeParameter('collectionName', i) as string;
          const desc  = this.getNodeParameter('collectionDescription', i, '') as string;
          const groupAccess = this.getNodeParameter('groupAccess', i, false) as boolean;
          const body: Record<string, unknown> = { name };
          if (desc) body.description = desc;
          if (groupAccess) body.group_access = groupAccess;
          responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'POST',
            url: `${baseUrl}/collection`,
            body,
            json: true,
          }, { oauth2: oAuth2Options });
        }

        else if (operation === 'addAssets') {
          const collId = this.getNodeParameter('collectionId', i) as string;
          const ids    = this.getNodeParameter('assetIds', i) as string;
          const additions = ids.split(',').map((id: string) => id.trim()).filter(Boolean);
          responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'PATCH',
            url: `${baseUrl}/collection/${collId}`,
            body: { additions },
            json: true,
          }, { oauth2: oAuth2Options });
          responseData = { status: 200, collectionId: collId, message: responseData || 'Assets added' };
        }

        else if (operation === 'find') {
          const keyword = this.getNodeParameter('collectionKeyword', i, '') as string;
          const limit   = this.getNodeParameter('collectionLimit', i, 10) as number;
          responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'POST',
            url: `${baseUrl}/collections`,
            body: { keyword, limit },
            json: true,
          }, { oauth2: oAuth2Options });
        }
      }

      // ─── ADDON operations ───
      else if (resource === 'addon') {

        if (operation === 'removeBackground') {
          const addonAssetId = this.getNodeParameter('addonAssetId', i) as string;
          const saveResultAs = this.getNodeParameter('bgSaveResultAs', i, 'add_new_asset') as string;
          const inheritMetadata = this.getNodeParameter('bgInheritMetadata', i, true) as boolean;
          const params: Record<string, string> = {};
          if (saveResultAs === 'add_new_asset') {
            params.mode = 'save_image';
            params.disposition = 'add_new_asset';
            if (inheritMetadata) params.metadata = 'inherit';
          }
          const qs = new URLSearchParams(params).toString();
          const bgUrl = qs ? `${baseUrl}/assets/${addonAssetId}/addons/bg_remove?${qs}` : `${baseUrl}/assets/${addonAssetId}/addons/bg_remove`;
          responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'GET',
            url: bgUrl,
            json: true,
          }, { oauth2: oAuth2Options });
          // Pass through full API response so new_asset_id is available for downstream nodes
          if (typeof responseData === 'object' && responseData !== null && !Array.isArray(responseData)) {
            responseData = { ...responseData, assetId: addonAssetId };
          } else {
            responseData = { assetId: addonAssetId, status: 200, ...(responseData && typeof responseData === 'object' ? responseData as object : {}) };
          }
        }

        else if (operation === 'indexFaces') {
          const addonAssetId = this.getNodeParameter('addonAssetId', i) as string;
          const updateMetadata = this.getNodeParameter('frUpdateMetadata', i, true) as boolean;
          const frUri = `${baseUrl}/assets/${addonAssetId}/addons/face_recognition`;
          const frBody = { disposition: { update_metadata: updateMetadata } };

          try {
            responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
              method: 'POST',
              url: frUri,
              body: frBody,
              json: true,
            }, { oauth2: oAuth2Options });
            if (typeof responseData === 'object' && responseData !== null) {
              responseData = { assetId: addonAssetId, status: 202, ...responseData };
            } else {
              responseData = { assetId: addonAssetId, status: 202, message: 'Face indexing queued' };
            }
          } catch (error: any) {
            const statusCode = error.statusCode || error.httpStatusCode || error.response?.status;
            if (statusCode === 409) {
              responseData = { assetId: addonAssetId, status: 409, message: 'Faces already indexed for this asset' };
            } else if (statusCode === 500) {
              // Known server-side bug: face_recognition addon returns 500 with OAuth2 Bearer
              // tokens but works with API key auth (x-filespin-api-key header).
              // Return a non-fatal result so the workflow can continue.
              responseData = {
                assetId: addonAssetId,
                status: 500,
                message: 'Face indexing failed — known server-side issue: the face_recognition endpoint does not support OAuth2 Bearer tokens. Use an HTTP Request node with x-filespin-api-key header as a workaround.',
              };
            } else {
              throw error;
            }
          }
        }

        else if (operation === 'getFaceIndexStatus') {
          const addonAssetId = this.getNodeParameter('addonAssetId', i) as string;
          try {
            responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
              method: 'GET',
              url: `${baseUrl}/assets/${addonAssetId}/addons/face_recognition`,
              json: true,
            }, { oauth2: oAuth2Options });
            responseData = { assetId: addonAssetId, state: responseData?.state || 'UNKNOWN' };
          } catch (error: any) {
            const statusCode = error.statusCode || error.httpStatusCode || error.response?.status;
            if (statusCode === 500) {
              // Server returns 500 when face indexing is still in progress (returns None to FastAPI)
              responseData = { assetId: addonAssetId, state: 'PROCESSING', message: 'Face indexing still in progress or not yet started' };
            } else {
              throw error;
            }
          }
        }

        else if (operation === 'getAutoTags') {
          const addonAssetId = this.getNodeParameter('addonAssetId', i) as string;
          responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'GET',
            url: `${baseUrl}/assets/${addonAssetId}/addons/image_analysis`,
            json: true,
          }, { oauth2: oAuth2Options });
          responseData = {
            assetId: addonAssetId,
            labelAnnotations: responseData.labelAnnotations || [],
            bestGuessLabels: responseData.bestGuessLabels || [],
          };
        }

        else if (operation === 'searchByFace') {
          const binaryProperty = this.getNodeParameter('faceSearchBinaryProperty', i, 'data') as string;
          const strictness     = this.getNodeParameter('faceSearchStrictness', i, 9.9) as number;
          const extendedResult = this.getNodeParameter('faceSearchExtended', i, false) as boolean;
          const filters        = this.getNodeParameter('faceSearchFilters', i, '') as string;
          const limitPerPage   = this.getNodeParameter('faceSearchLimit', i, 30) as number;

          const binaryData = this.helpers.assertBinaryData(i, binaryProperty);
          const dataBuffer = await this.helpers.getBinaryDataBuffer(i, binaryProperty);

          const faceFields: Array<{ name: string; value: Buffer | string; filename?: string; contentType?: string }> = [
            { name: 'image', value: dataBuffer, filename: binaryData.fileName || 'face-search.jpg', contentType: binaryData.mimeType || 'image/jpeg' },
            { name: 'strictness', value: String(strictness) },
            { name: 'extended_result', value: String(extendedResult) },
            { name: 'limit_per_page', value: String(limitPerPage) },
            { name: 'save_search', value: 'true' },
          ];
          if (filters) faceFields.push({ name: 'filters', value: filters });
          const faceUpload = buildMultipart(faceFields);

          responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'POST',
            url: `${baseUrl}/ml/people/facesearch`,
            body: faceUpload.body,
            headers: { 'Content-Type': faceUpload.contentType },
          }, { oauth2: oAuth2Options });

          responseData = {
            matches: responseData?.data?.matches || [],
            hits: responseData?.hits || 0,
            searchId: responseData?.search_id || null,
            page: responseData?.page || 1,
            limitPerPage: responseData?.limit_per_page || 30,
            extendedResult: responseData?.data?.extended_result || null,
          };
        }
      }

      // ─── SHARE operations ───
      else if (resource === 'share') {
        if (operation === 'createSharePage') {
          const assetIdsStr = this.getNodeParameter('shareAssetIds', i) as string;
          const fileIds = assetIdsStr.split(',').map((id: string) => id.trim()).filter(Boolean);
          const title = this.getNodeParameter('shareTitle', i, '') as string;
          const emailTo = this.getNodeParameter('shareEmailTo', i, '') as string;
          const expiry = this.getNodeParameter('shareExpiry', i, 'WEEK') as string;
          const description = this.getNodeParameter('shareDescription', i, '') as string;
          const password = this.getNodeParameter('sharePassword', i, '') as string;
          const includeOriginal = this.getNodeParameter('shareIncludeOriginal', i, false) as boolean;
          const enableOdi = this.getNodeParameter('shareEnableOdi', i, true) as boolean;
          const videoTranscodesStr = this.getNodeParameter('shareVideoTranscodes', i, '') as string;
          const brandingPrimaryColor = this.getNodeParameter('shareBrandingPrimaryColor', i, '') as string;
          const brandingBgColor = this.getNodeParameter('shareBrandingBgColor', i, '') as string;
          const brandingLogoAssetId = this.getNodeParameter('shareBrandingLogoAssetId', i, '') as string;
          const allowFeedback = this.getNodeParameter('shareAllowFeedback', i, false) as boolean;
          const allowApproval = this.getNodeParameter('shareAllowApproval', i, false) as boolean;

          // Build access control
          const accessControl: Record<string, string> = { expiry };
          if (password) accessControl.password = password;

          // Build download options (match Make.com structure exactly)
          const downloadOptions: Record<string, unknown> = {
            include_original: includeOriginal,
            image: { odi: { enabled: enableOdi } },
            document: ['original'],
          };
          if (videoTranscodesStr) {
            downloadOptions.video = videoTranscodesStr.split(',').map((v: string) => v.trim()).filter(Boolean);
          }

          // Build branding
          const branding: Record<string, string> = {};
          if (brandingPrimaryColor) branding.primary_color = brandingPrimaryColor;
          if (brandingBgColor) branding.background_color = brandingBgColor;
          if (brandingLogoAssetId) {
            branding.logo_source = 'asset';
            branding.logo_asset_id = brandingLogoAssetId;
          }

          const body: Record<string, unknown> = {
            file_ids: fileIds,
            title,
            description: description || undefined,
            access_control: accessControl,
            download_options: downloadOptions,
            allow_feedback: allowFeedback,
            allow_approval: allowApproval,
          };
          if (emailTo) {
            body.email_to = emailTo.split(',').map((e: string) => e.trim()).filter(Boolean);
          }
          if (Object.keys(branding).length > 0) body.branding = branding;

          responseData = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
            method: 'PUT',
            url: `${baseUrl}/assetshare`,
            body,
            json: true,
          }, { oauth2: oAuth2Options });
          // Normalize response for downstream: url or share_url, share_id or id
          if (responseData && typeof responseData === 'object') {
            const r = responseData as Record<string, unknown>;
            if (r.share_url && !r.url) r.url = r.share_url;
            if (r.share_id && !r.id) r.id = r.share_id;
          }
        }
      }

      // Push result
      if (Array.isArray(responseData)) {
        returnData.push(...responseData.map((d: any) => ({ json: d })));
      } else {
        returnData.push({ json: responseData || {} });
      }
    }

    return [returnData];
  }
}
