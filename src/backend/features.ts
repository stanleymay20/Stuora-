// Public feature flags and operator data. Expo only inlines EXPO_PUBLIC_*
// values accessed literally, so each one is listed explicitly. These are
// switches and public facts only; provider API keys live in Supabase Edge
// Function secrets and never reach the client bundle.
import { readOperatorConfig } from '../legal/operator';

export const features = {
  employerReview: ['test', 'staging'].includes(process.env.EXPO_PUBLIC_STUORA_ENV ?? '')
    && process.env.EXPO_PUBLIC_GISMATE_EMPLOYERS === 'enabled',
  /** Calls the stuora-assistant Edge Function (Groq → Cloudflare → rules). */
  aiAssistant: process.env.EXPO_PUBLIC_STUORA_AI_ASSISTANT === 'enabled',
  /** Shows licensed Jobs/Events feeds from the external-data Edge Function. */
  externalFeeds: process.env.EXPO_PUBLIC_STUORA_EXTERNAL_FEEDS === 'enabled',
  /** VBB journey planning in the arrival guide (external-data "journey"). Follows the
   *  external-data flag; the server stays the gate and answers FEATURE_DISABLED without a key. */
  transitPlanner: process.env.EXPO_PUBLIC_STUORA_EXTERNAL_FEEDS === 'enabled'
    && process.env.EXPO_PUBLIC_STUORA_TRANSIT !== 'disabled',
  /** City picker "Check": Gismate Location Engine (GeoNames), OpenStreetMap only as fallback. */
  cityLookup: process.env.EXPO_PUBLIC_STUORA_CITY_LOOKUP === 'enabled',
  /** Listing photos through the trusted listing-photo-intake Edge Function. The
   *  server stays the gate: it refuses writes until its own activation is set. */
  listingPhotos: process.env.EXPO_PUBLIC_STUORA_LISTING_PHOTOS === 'enabled',
  /** Group file listing/save is staging-only and remains OFF without explicit build configuration. */
  groupFiles: process.env.EXPO_PUBLIC_STUORA_ENV === 'staging'
    && process.env.EXPO_PUBLIC_STUORA_GROUP_FILES === 'enabled',
  /** Trusted group-photo uploads are independently gated and OFF by default. */
  groupPhotoUploads: process.env.EXPO_PUBLIC_STUORA_ENV === 'staging'
    && process.env.EXPO_PUBLIC_STUORA_GROUP_FILES === 'enabled'
    && process.env.EXPO_PUBLIC_STUORA_GROUP_UPLOADS === 'enabled',
  /** PDFs can be submitted only in reviewed staging builds; scanner remains mandatory. */
  groupDocumentUploads: process.env.EXPO_PUBLIC_STUORA_ENV === 'staging'
    && process.env.EXPO_PUBLIC_STUORA_GROUP_FILES === 'enabled'
    && process.env.EXPO_PUBLIC_STUORA_GROUP_DOCUMENT_UPLOADS === 'enabled',
};

export const operator = readOperatorConfig({
  EXPO_PUBLIC_STUORA_OPERATOR_NAME: process.env.EXPO_PUBLIC_STUORA_OPERATOR_NAME,
  EXPO_PUBLIC_STUORA_OPERATOR_ADDRESS: process.env.EXPO_PUBLIC_STUORA_OPERATOR_ADDRESS,
  EXPO_PUBLIC_STUORA_OPERATOR_EMAIL: process.env.EXPO_PUBLIC_STUORA_OPERATOR_EMAIL,
  EXPO_PUBLIC_STUORA_WEB_HOST: process.env.EXPO_PUBLIC_STUORA_WEB_HOST,
  EXPO_PUBLIC_STUORA_EMAIL_PROVIDER: process.env.EXPO_PUBLIC_STUORA_EMAIL_PROVIDER,
  EXPO_PUBLIC_STUORA_OPERATOR_REPRESENTATIVE: process.env.EXPO_PUBLIC_STUORA_OPERATOR_REPRESENTATIVE,
  EXPO_PUBLIC_STUORA_OPERATOR_REGISTER: process.env.EXPO_PUBLIC_STUORA_OPERATOR_REGISTER,
  EXPO_PUBLIC_STUORA_OPERATOR_VAT_ID: process.env.EXPO_PUBLIC_STUORA_OPERATOR_VAT_ID,
  EXPO_PUBLIC_STUORA_PRIVACY_CONTACT: process.env.EXPO_PUBLIC_STUORA_PRIVACY_CONTACT,
  EXPO_PUBLIC_STUORA_SUPERVISORY_AUTHORITY: process.env.EXPO_PUBLIC_STUORA_SUPERVISORY_AUTHORITY,
  EXPO_PUBLIC_STUORA_LEGAL_REVIEWED: process.env.EXPO_PUBLIC_STUORA_LEGAL_REVIEWED,
});
