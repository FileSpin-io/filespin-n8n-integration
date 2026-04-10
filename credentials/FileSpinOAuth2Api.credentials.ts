/**
 * FileSpin OAuth2 Credentials for n8n
 * ====================================
 *
 * Same OAuth2 Authorization Code flow as Make.com and Zapier integrations.
 * Users select their FileSpin environment and authenticate via OAuth2.
 */

import {
  ICredentialType,
  INodeProperties,
} from 'n8n-workflow';

export class FileSpinOAuth2Api implements ICredentialType {
  name = 'fileSpinOAuth2Api';
  displayName = 'FileSpin OAuth2 API';
  documentationUrl = 'https://developers.filespin.io/api-reference/tools/workflow-integrations/';

  extends = ['oAuth2Api'];

  properties: INodeProperties[] = [
    {
      displayName: 'Environment',
      name: 'domain',
      type: 'options',
      options: [
        { name: 'Production',  value: 'app.filespin.io' },
        { name: 'Staging',     value: 'appdev.filespin.io' },
      ],
      default: 'app.filespin.io',
      description: 'Select your FileSpin environment',
    },
    {
      displayName: 'Grant Type',
      name: 'grantType',
      type: 'hidden',
      default: 'authorizationCode',
    },
    {
      displayName: 'Authorization URL',
      name: 'authUrl',
      type: 'hidden',
      default: '=https://{{$self.domain}}/oauth/authorize',
    },
    {
      displayName: 'Access Token URL',
      name: 'accessTokenUrl',
      type: 'hidden',
      default: '=https://{{$self.domain}}/oauth/token',
    },
    {
      displayName: 'Client ID',
      name: 'clientId',
      type: 'hidden',
      default: '=n8n_filespin_production',
    },
    {
      displayName: 'Client Secret',
      name: 'clientSecret',
      type: 'hidden',
      default: '=c_xGTtPfnYhwJI-35kfi2WJWbH7DF97Z41hi7YFi5RXje5reHkjif59TVlfCC34H',
    },
    {
      displayName: 'Scope',
      name: 'scope',
      type: 'hidden',
      default: 'read_assets write_assets manage_collections',
    },
    {
      displayName: 'Auth URI Query Parameters',
      name: 'authQueryParameters',
      type: 'hidden',
      default: '',
    },
    {
      displayName: 'Authentication',
      name: 'authentication',
      type: 'hidden',
      default: 'header',
    },
  ];
}
