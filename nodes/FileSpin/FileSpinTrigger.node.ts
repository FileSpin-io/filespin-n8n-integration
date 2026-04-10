/**
 * FileSpin Trigger Node for n8n
 * ==============================
 *
 * Webhook-based triggers for FileSpin events.
 * Matches the 6 triggers from Make.com and Zapier integrations.
 */

import {
  IHookFunctions,
  IWebhookFunctions,
  IWebhookResponseData,
  INodeType,
  INodeTypeDescription,
} from 'n8n-workflow';

export class FileSpinTrigger implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'FileSpin Trigger',
    name: 'fileSpinTrigger',
    icon: 'file:filespin.svg',
    group: ['trigger'],
    version: 1,
    subtitle: '={{$parameter["event"]}}',
    description: 'Triggers when events happen in FileSpin (new asset, processed, updated, deleted, etc.)',
    defaults: { name: 'FileSpin Trigger' },
    inputs: [],
    outputs: ['main'],
    credentials: [
      {
        name: 'fileSpinOAuth2Api',
        required: true,
      },
    ],
    webhooks: [
      {
        name: 'default',
        httpMethod: 'POST',
        responseMode: 'onReceived',
        path: 'webhook',
      },
    ],
    properties: [
      {
        displayName: 'Event',
        name: 'event',
        type: 'options',
        required: true,
        default: 'asset.processed',
        options: [
          { name: 'New Asset Uploaded',       value: 'asset.created',         description: 'Fires when a new asset is uploaded' },
          { name: 'Asset Processing Complete', value: 'asset.processed',      description: 'Fires when asset finishes processing (most useful)' },
          { name: 'Asset Updated',            value: 'asset.updated',         description: 'Fires when asset metadata is changed' },
          { name: 'Asset Deleted',            value: 'asset.deleted',         description: 'Fires when an asset is moved to trash' },
          { name: 'Asset Processing Failed',  value: 'asset.failed',          description: 'Fires when processing encounters an error' },
          { name: 'Addon Processing Complete', value: 'asset.addon-processed', description: 'Fires when an addon finishes' },
        ],
      },
    ],
  };

  webhookMethods = {
    default: {
      async checkExists(this: IHookFunctions): Promise<boolean> {
        // We always re-register to keep things simple
        return false;
      },

      async create(this: IHookFunctions): Promise<boolean> {
        const webhookUrl = this.getNodeWebhookUrl('default')!;
        const event = this.getNodeParameter('event') as string;
        const credentials = await this.getCredentials('fileSpinOAuth2Api');
        const domain = (credentials.domain as string) || 'appdev.filespin.io';
        const baseUrl = `https://${domain}/api/v1`;

        const oAuth2Options = { tokenType: 'Bearer' };
        const response = await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
          method: 'POST',
          url: `${baseUrl}/webhooks`,
          body: { url: webhookUrl, events: [event] },
          json: true,
        }, { oauth2: oAuth2Options });

        // Store the webhook ID for deletion later
        const webhookData = this.getWorkflowStaticData('node');
        webhookData.webhookId = response.id;

        return true;
      },

      async delete(this: IHookFunctions): Promise<boolean> {
        const webhookData = this.getWorkflowStaticData('node');
        const webhookId = webhookData.webhookId;

        if (webhookId) {
          const credentials = await this.getCredentials('fileSpinOAuth2Api');
          const domain = (credentials.domain as string) || 'appdev.filespin.io';
          const baseUrl = `https://${domain}/api/v1`;

          try {
            const oAuth2Options = { tokenType: 'Bearer' };
            await this.helpers.httpRequestWithAuthentication.call(this, 'fileSpinOAuth2Api', {
              method: 'DELETE',
              url: `${baseUrl}/webhooks/${webhookId}`,
              json: true,
            }, { oauth2: oAuth2Options });
          } catch (error) {
            // Webhook might already be deleted — ignore
          }
          delete webhookData.webhookId;
        }

        return true;
      },
    },
  };

  async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
    const body = this.getBodyData();
    return {
      workflowData: [this.helpers.returnJsonArray(body)],
    };
  }
}
