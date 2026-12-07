/**
 * FileSpin OAuth2 Credentials for n8n
 * ====================================
 *
 * OAuth2 Authorization Code flow for FileSpin API.
 * Users must request their Client ID and Client Secret from FileSpin
 * before setting up this credential.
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
        { name: 'Development (appdev)', value: 'appdev.filespin.io' },
      ],
      default: 'app.filespin.io',
      description: 'Select your FileSpin environment',
    },
    {
      displayName: 'Client ID',
      name: 'clientId',
      type: 'string',
      default: '',
      required: true,
      description: 'OAuth2 Client ID provided by FileSpin. Contact FileSpin to obtain your credentials.',
    },
    {
      displayName: 'Client Secret',
      name: 'clientSecret',
      type: 'string',
      typeOptions: { password: true },
      default: '',
      required: true,
      description: 'OAuth2 Client Secret provided by FileSpin. Contact FileSpin to obtain your credentials.',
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
