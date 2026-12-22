export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      benefit_redemptions: {
        Row: {
          benefit_id: string
          id: string
          redeemed_at: string
          savings_cents: number
          user_id: string
        }
        Insert: {
          benefit_id: string
          id?: string
          redeemed_at?: string
          savings_cents: number
          user_id: string
        }
        Update: {
          benefit_id?: string
          id?: string
          redeemed_at?: string
          savings_cents?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "benefit_redemptions_benefit_id_fkey"
            columns: ["benefit_id"]
            isOneToOne: false
            referencedRelation: "student_benefits"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "benefit_redemptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_members: {
        Row: {
          conversation_id: string
          joined_at: string
          user_id: string
        }
        Insert: {
          conversation_id: string
          joined_at?: string
          user_id: string
        }
        Update: {
          conversation_id?: string
          joined_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_members_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          created_at: string
          creator_id: string
          id: string
          listing_id: string | null
          title: string
        }
        Insert: {
          created_at?: string
          creator_id: string
          id?: string
          listing_id?: string | null
          title?: string
        }
        Update: {
          created_at?: string
          creator_id?: string
          id?: string
          listing_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      event_details: {
        Row: {
          capacity: number | null
          ends_at: string | null
          listing_id: string
          starts_at: string
          venue_name: string | null
        }
        Insert: {
          capacity?: number | null
          ends_at?: string | null
          listing_id: string
          starts_at: string
          venue_name?: string | null
        }
        Update: {
          capacity?: number | null
          ends_at?: string | null
          listing_id?: string
          starts_at?: string
          venue_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "event_details_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: true
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      housing_details: {
        Row: {
          available_from: string | null
          available_until: string | null
          bills_included: boolean
          deposit_cents: number | null
          furnished: boolean
          housing_type: string
          listing_id: string
          rent_cents: number
          room_size_sqm: number | null
        }
        Insert: {
          available_from?: string | null
          available_until?: string | null
          bills_included?: boolean
          deposit_cents?: number | null
          furnished?: boolean
          housing_type: string
          listing_id: string
          rent_cents: number
          room_size_sqm?: number | null
        }
        Update: {
          available_from?: string | null
          available_until?: string | null
          bills_included?: boolean
          deposit_cents?: number | null
          furnished?: boolean
          housing_type?: string
          listing_id?: string
          rent_cents?: number
          room_size_sqm?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "housing_details_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: true
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      job_applications: {
        Row: {
          applicant_id: string
          cover_note: string
          created_at: string
          id: string
          job_listing_id: string
          status: Database["public"]["Enums"]["application_status"]
          withdrawn_at: string | null
        }
        Insert: {
          applicant_id: string
          cover_note?: string
          created_at?: string
          id?: string
          job_listing_id: string
          status?: Database["public"]["Enums"]["application_status"]
          withdrawn_at?: string | null
        }
        Update: {
          applicant_id?: string
          cover_note?: string
          created_at?: string
          id?: string
          job_listing_id?: string
          status?: Database["public"]["Enums"]["application_status"]
          withdrawn_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "job_applications_applicant_id_fkey"
            columns: ["applicant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "job_applications_job_listing_id_fkey"
            columns: ["job_listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      job_details: {
        Row: {
          application_url: string | null
          company_name: string
          compensation_text: string
          hours_per_week_max: number | null
          hours_per_week_min: number | null
          listing_id: string
          workplace_mode: Database["public"]["Enums"]["workplace_mode"] | null
        }
        Insert: {
          application_url?: string | null
          company_name: string
          compensation_text?: string
          hours_per_week_max?: number | null
          hours_per_week_min?: number | null
          listing_id: string
          workplace_mode?: Database["public"]["Enums"]["workplace_mode"] | null
        }
        Update: {
          application_url?: string | null
          company_name?: string
          compensation_text?: string
          hours_per_week_max?: number | null
          hours_per_week_min?: number | null
          listing_id?: string
          workplace_mode?: Database["public"]["Enums"]["workplace_mode"] | null
        }
        Relationships: [
          {
            foreignKeyName: "job_details_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: true
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      listing_media: {
        Row: {
          created_at: string
          id: string
          listing_id: string
          object_path: string
          sort_order: number
        }
        Insert: {
          created_at?: string
          id?: string
          listing_id: string
          object_path: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          id?: string
          listing_id?: string
          object_path?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "listing_media_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      listings: {
        Row: {
          audience: Database["public"]["Enums"]["content_audience"]
          city: string
          created_at: string
          currency: string
          description: string
          id: string
          kind: Database["public"]["Enums"]["listing_kind"]
          owner_id: string
          price_cents: number | null
          review_status: string
          reviewed_at: string | null
          status: Database["public"]["Enums"]["listing_status"]
          title: string
          updated_at: string
        }
        Insert: {
          city: string
          created_at?: string
          currency?: string
          description?: string
          id?: string
          kind: Database["public"]["Enums"]["listing_kind"]
          owner_id: string
          price_cents?: number | null
          status?: Database["public"]["Enums"]["listing_status"]
          title: string
          updated_at?: string
        }
        Update: {
          city?: string
          created_at?: string
          currency?: string
          description?: string
          id?: string
          kind?: Database["public"]["Enums"]["listing_kind"]
          owner_id?: string
          price_cents?: number | null
          status?: Database["public"]["Enums"]["listing_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "listings_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_details: {
        Row: {
          item_condition: Database["public"]["Enums"]["marketplace_condition"]
          listing_id: string
          pickup_only: boolean
          quantity: number
        }
        Insert: {
          item_condition?: Database["public"]["Enums"]["marketplace_condition"]
          listing_id: string
          pickup_only?: boolean
          quantity?: number
        }
        Update: {
          item_condition?: Database["public"]["Enums"]["marketplace_condition"]
          listing_id?: string
          pickup_only?: boolean
          quantity?: number
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_details_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: true
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          body: string
          conversation_id: string
          created_at: string
          id: string
          sender_id: string
        }
        Insert: {
          body: string
          conversation_id: string
          created_at?: string
          id?: string
          sender_id: string
        }
        Update: {
          body?: string
          conversation_id?: string
          created_at?: string
          id?: string
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      account_suspensions: {
        Row: { reason: string; suspended_at: string; suspended_by: string | null; user_id: string }
        Insert: never
        Update: never
        Relationships: []
      }
      moderation_notices: {
        Row: {
          created_at: string
          id: string
          kind: "report_outcome" | "content_action" | "account_suspended" | "suspension_lifted"
          message: string
          read_at: string | null
          report_id: string | null
          user_id: string
        }
        Insert: never
        Update: { read_at?: string | null }
        Relationships: []
      }
      profiles: {
        Row: {
          account_kind: Database["public"]["Enums"]["account_kind"]
          discovery_audience: Database["public"]["Enums"]["content_audience"]
          avatar_path: string | null
          bio: string
          city: string
          created_at: string
          display_name: string
          discoverable_consented_at: string | null
          id: string
          is_discoverable: boolean
          student_status: Database["public"]["Enums"]["student_verification_status"]
          updated_at: string
        }
        Insert: {
          account_kind?: Database["public"]["Enums"]["account_kind"]
          avatar_path?: string | null
          bio?: string
          city: string
          created_at?: string
          display_name: string
          discoverable_consented_at?: string | null
          id: string
          is_discoverable?: boolean
          student_status?: Database["public"]["Enums"]["student_verification_status"]
          updated_at?: string
        }
        Update: {
          account_kind?: Database["public"]["Enums"]["account_kind"]
          avatar_path?: string | null
          bio?: string
          city?: string
          created_at?: string
          display_name?: string
          discoverable_consented_at?: string | null
          id?: string
          is_discoverable?: boolean
          student_status?: Database["public"]["Enums"]["student_verification_status"]
          updated_at?: string
        }
        Relationships: []
      }
      reports: {
        Row: {
          created_at: string
          details: string
          id: string
          listing_id: string | null
          reason: Database["public"]["Enums"]["report_reason"]
          reported_user_id: string | null
          reporter_id: string
          content_snapshot: string | null
          decided_at: string | null
          decided_by: string | null
          decision: string | null
          decision_reason: string | null
          group_message_id: string | null
          message_id: string | null
          status: "open" | "actioned" | "dismissed"
        }
        Insert: {
          created_at?: string
          details?: string
          id?: string
          listing_id?: string | null
          reason: Database["public"]["Enums"]["report_reason"]
          reported_user_id?: string | null
          reporter_id: string
          content_snapshot?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision?: string | null
          decision_reason?: string | null
          group_message_id?: string | null
          message_id?: string | null
          status?: "open" | "actioned" | "dismissed"
        }
        Update: {
          created_at?: string
          details?: string
          id?: string
          listing_id?: string | null
          reason?: Database["public"]["Enums"]["report_reason"]
          reported_user_id?: string | null
          reporter_id?: string
          content_snapshot?: string | null
          decided_at?: string | null
          decided_by?: string | null
          decision?: string | null
          decision_reason?: string | null
          group_message_id?: string | null
          message_id?: string | null
          status?: "open" | "actioned" | "dismissed"
        }
        Relationships: [
          {
            foreignKeyName: "reports_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_reported_user_id_fkey"
            columns: ["reported_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_listings: {
        Row: {
          created_at: string
          listing_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          listing_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          listing_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "saved_listings_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "saved_listings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      student_group_bans: {
        Row: { group_id: string; user_id: string; banned_by: string; banned_at: string }
        Insert: { group_id: string; user_id: string; banned_by: string; banned_at?: string }
        Update: { group_id?: string; user_id?: string; banned_by?: string; banned_at?: string }
        Relationships: [
          { foreignKeyName: "student_group_bans_group_id_fkey"; columns: ["group_id"]; isOneToOne: false; referencedRelation: "student_groups"; referencedColumns: ["id"] },
          { foreignKeyName: "student_group_bans_user_id_fkey"; columns: ["user_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
          { foreignKeyName: "student_group_bans_banned_by_fkey"; columns: ["banned_by"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
      student_group_files: {
        Row: {
          id: string; group_id: string; uploader_id: string; original_name: string;
          object_path: string; media_type: "application/pdf" | "image/webp";
          size_bytes: number; status: "pending_review" | "approved" | "blocked";
          inspection_method: string | null; inspected_at: string | null; created_at: string;
          scan_sha256: string | null; scan_engine: string | null;
        }
        Insert: {
          id?: string; group_id: string; uploader_id: string; original_name: string;
          object_path: string; media_type: "application/pdf" | "image/webp";
          size_bytes: number; status?: "pending_review" | "approved" | "blocked";
          inspection_method?: string | null; inspected_at?: string | null; created_at?: string;
          scan_sha256?: string | null; scan_engine?: string | null;
        }
        Update: {
          id?: string; group_id?: string; uploader_id?: string; original_name?: string;
          object_path?: string; media_type?: "application/pdf" | "image/webp";
          size_bytes?: number; status?: "pending_review" | "approved" | "blocked";
          inspection_method?: string | null; inspected_at?: string | null; created_at?: string;
          scan_sha256?: string | null; scan_engine?: string | null;
        }
        Relationships: [
          { foreignKeyName: "student_group_files_group_id_fkey"; columns: ["group_id"]; isOneToOne: false; referencedRelation: "student_groups"; referencedColumns: ["id"] },
          { foreignKeyName: "student_group_files_uploader_id_fkey"; columns: ["uploader_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
      student_group_members: {
        Row: { group_id: string; user_id: string; joined_at: string }
        Insert: { group_id: string; user_id: string; joined_at?: string }
        Update: { group_id?: string; user_id?: string; joined_at?: string }
        Relationships: [
          { foreignKeyName: "student_group_members_group_id_fkey"; columns: ["group_id"]; isOneToOne: false; referencedRelation: "student_groups"; referencedColumns: ["id"] },
          { foreignKeyName: "student_group_members_user_id_fkey"; columns: ["user_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
      student_group_messages: {
        Row: { id: string; group_id: string; author_id: string; body: string; created_at: string }
        Insert: { id?: string; group_id: string; author_id: string; body: string; created_at?: string }
        Update: { id?: string; group_id?: string; author_id?: string; body?: string; created_at?: string }
        Relationships: [
          { foreignKeyName: "student_group_messages_group_id_fkey"; columns: ["group_id"]; isOneToOne: false; referencedRelation: "student_groups"; referencedColumns: ["id"] },
          { foreignKeyName: "student_group_messages_author_id_fkey"; columns: ["author_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
      student_groups: {
        Row: { id: string; owner_id: string; name: string; description: string; city: string; topic: string; created_at: string; updated_at: string; audience: Database["public"]["Enums"]["content_audience"] }
        Insert: { id?: string; owner_id: string; name: string; description?: string; city: string; topic: string; created_at?: string; updated_at?: string }
        Update: { id?: string; owner_id?: string; name?: string; description?: string; city?: string; topic?: string; created_at?: string; updated_at?: string }
        Relationships: [
          { foreignKeyName: "student_groups_owner_id_fkey"; columns: ["owner_id"]; isOneToOne: false; referencedRelation: "profiles"; referencedColumns: ["id"] },
        ]
      }
      student_benefits: {
        Row: {
          offer_kind: string | null
          redemption_url: string | null
          redemption_instructions: string | null
          subscription_terms: string | null
          benefit_type: Database["public"]["Enums"]["benefit_type"]
          created_at: string
          currency: string
          description: string
          eligibility_text: string
          ends_at: string | null
          id: string
          listing_id: string | null
          original_price_cents: number | null
          sponsor_name: string
          sponsor_url: string | null
          starts_at: string | null
          student_price_cents: number | null
          terms_url: string | null
          title: string
          verified_at: string | null
        }
        Insert: {
          offer_kind?: string | null
          redemption_url?: string | null
          redemption_instructions?: string | null
          subscription_terms?: string | null
          benefit_type: Database["public"]["Enums"]["benefit_type"]
          created_at?: string
          currency?: string
          description?: string
          eligibility_text?: string
          ends_at?: string | null
          id?: string
          listing_id?: string | null
          original_price_cents?: number | null
          sponsor_name: string
          sponsor_url?: string | null
          starts_at?: string | null
          student_price_cents?: number | null
          terms_url?: string | null
          title: string
          verified_at?: string | null
        }
        Update: {
          offer_kind?: string | null
          redemption_url?: string | null
          redemption_instructions?: string | null
          subscription_terms?: string | null
          benefit_type?: Database["public"]["Enums"]["benefit_type"]
          created_at?: string
          currency?: string
          description?: string
          eligibility_text?: string
          ends_at?: string | null
          id?: string
          listing_id?: string | null
          original_price_cents?: number | null
          sponsor_name?: string
          sponsor_url?: string | null
          starts_at?: string | null
          student_price_cents?: number | null
          terms_url?: string | null
          title?: string
          verified_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_benefits_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_details: {
        Row: {
          capacity: number
          destination: string
          ends_at: string | null
          estimated_cost_cents: number | null
          listing_id: string
          starts_at: string
        }
        Insert: {
          capacity: number
          destination: string
          ends_at?: string | null
          estimated_cost_cents?: number | null
          listing_id: string
          starts_at: string
        }
        Update: {
          capacity?: number
          destination?: string
          ends_at?: string | null
          estimated_cost_cents?: number | null
          listing_id?: string
          starts_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_details_listing_id_fkey"
            columns: ["listing_id"]
            isOneToOne: true
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
        ]
      }
      trip_participants: {
        Row: {
          joined_at: string
          trip_listing_id: string
          user_id: string
        }
        Insert: {
          joined_at?: string
          trip_listing_id: string
          user_id: string
        }
        Update: {
          joined_at?: string
          trip_listing_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trip_participants_trip_listing_id_fkey"
            columns: ["trip_listing_id"]
            isOneToOne: false
            referencedRelation: "listings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trip_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      publish_student_activity: {
        Args: { p_kind: 'trip' | 'job' | 'event'; p_title: string; p_city: string; p_description: string; p_details: Json }
        Returns: string
      }
      student_activity_response: {
        Args: { p_id: string; p_action: string; p_note?: string }
        Returns: Json
      }
      close_student_activity: { Args: { p_id: string }; Returns: undefined }
      delete_student_group_file: { Args: { p_file: string }; Returns: boolean }
      am_i_moderator: { Args: Record<string, never>; Returns: boolean }
      conversation_safety_state: {
        Args: { p_conversation: string }
        Returns: { closed: boolean; blocked_by_me: boolean; other_member_left: boolean }
      }
      export_my_data: { Args: Record<string, never>; Returns: Json }
      lift_suspension: { Args: { p_user: string; p_reason: string }; Returns: undefined }
      my_republishable_listings: { Args: Record<string, never>; Returns: string[] }
      republish_listing_after_suspension: { Args: { p_listing: string }; Returns: undefined }
      moderate_report: {
        Args: { p_report: string; p_action: "dismiss" | "remove_content" | "suspend_user"; p_reason: string }
        Returns: undefined
      }
      list_pending_student_activities: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
          kind: Database["public"]["Enums"]["listing_kind"]
          title: string
          description: string
          city: string
          owner_id: string
          created_at: string
          details: Json | null
        }[]
      }
      review_student_activity: {
        Args: { p_listing: string; p_decision: "approve" | "reject"; p_reason: string }
        Returns: undefined
      }
      moderation_queue: {
        Args: { p_status?: "open" | "actioned" | "dismissed"; p_limit?: number }
        Returns: {
          id: string
          created_at: string
          reason: Database["public"]["Enums"]["report_reason"]
          details: string
          status: string
          target_kind: "listing" | "group_message" | "message" | "user"
          listing_id: string | null
          group_message_id: string | null
          message_id: string | null
          reported_user_id: string | null
          content_snapshot: string | null
          prior_reports: number
          decision: string | null
          decision_reason: string | null
          decided_at: string | null
        }[]
      }
      report_content: {
        Args: {
          p_target_kind: "listing" | "group_message" | "message" | "user"
          p_target_id: string
          p_reason: Database["public"]["Enums"]["report_reason"]
          p_details?: string
        }
        Returns: string
      }
      set_conversation_block: { Args: { p_conversation: string; p_block: boolean }; Returns: undefined }
      set_profile_discovery: { Args: { p_discoverable: boolean }; Returns: string | null }
      set_profile_discovery_audience: { Args: { p_audience: Database["public"]["Enums"]["content_audience"] }; Returns: undefined }
      set_listing_audience: { Args: { p_listing: string; p_audience: Database["public"]["Enums"]["content_audience"] }; Returns: undefined }
      set_student_group_audience: { Args: { p_group: string; p_audience: Database["public"]["Enums"]["content_audience"] }; Returns: undefined }
      my_student_verification: { Args: Record<string, never>; Returns: Json }
      confirm_institution_email: { Args: { p_code: string }; Returns: Json }
      remove_student_affiliation: { Args: { p_affiliation: string }; Returns: undefined }
      request_institution: {
        Args: { p_name: string; p_email_domain: string; p_country_code?: string | null; p_website?: string | null }
        Returns: string
      }
      request_employer_review: { Args: { p_company: string; p_domain: string }; Returns: string }
      employer_requests: {
        Args: { p_review: boolean }
        Returns: { request_id: string; company: string; domain: string; state: string; work_email: string | null }[]
      }
      decide_employer: { Args: { p_request: string; p_action: string }; Returns: undefined }
      submit_employer_job: {
        Args: { p_request: string; p_audience: Database["public"]["Enums"]["content_audience"]
          p_title: string; p_city: string; p_description: string; p_pay: string; p_mode: string }
        Returns: string
      }
      is_employer_job: { Args: { p_listing: string }; Returns: boolean }
      job_sources: { Args: { p_listings: string[] }; Returns: { listing_id: string; source: string }[] }
      am_i_platform_admin: { Args: Record<string, never>; Returns: boolean }
      save_student_listing_for_audience: {
        Args: {
          p_audience: Database["public"]["Enums"]["content_audience"]; p_kind: Database["public"]["Enums"]["listing_kind"]
          p_title: string; p_description: string; p_city: string; p_price_cents: number; p_housing_type: string | null
          p_furnished: boolean | null; p_bills_included: boolean | null; p_condition: Database["public"]["Enums"]["marketplace_condition"] | null
        }
        Returns: string
      }
      publish_student_activity_for_audience: {
        Args: {
          p_audience: Database["public"]["Enums"]["content_audience"]; p_kind: Database["public"]["Enums"]["listing_kind"]
          p_title: string; p_city: string; p_description: string; p_details: Json
        }
        Returns: string
      }
      create_student_group_for_audience: {
        Args: { p_audience: Database["public"]["Enums"]["content_audience"]; p_name: string; p_description: string; p_city: string; p_topic: string }
        Returns: string
      }
      admin_list_institution_requests: {
        Args: Record<string, never>
        Returns: {
          id: string; requester_id: string; institution_name: string; country_code: string | null; email_domain: string
          website: string | null; status: "pending" | "approved" | "rejected"; review_note: string | null
          reviewed_by: string | null; reviewed_at: string | null; created_at: string
        }[]
      }
      admin_review_institution_request: {
        Args: {
          p_request: string; p_decision: "approve" | "reject"; p_note: string
          p_policy?: Database["public"]["Enums"]["institution_domain_policy"] | null; p_include_subdomains?: boolean
        }
        Returns: undefined
      }
      admin_upsert_institution_domain: {
        Args: {
          p_institution_name: string; p_country_code: string | null; p_website: string | null; p_domain: string
          p_policy: Database["public"]["Enums"]["institution_domain_policy"]; p_include_subdomains?: boolean; p_active?: boolean
        }
        Returns: string
      }
      admin_find_student_affiliations: {
        Args: { p_query: string }
        Returns: {
          id: string; user_id: string; display_name: string | null; institution: string; email: string
          grants_student: boolean; verified_at: string; expires_at: string; revoked_at: string | null; revoked_by_admin: boolean
        }[]
      }
      admin_revoke_student_affiliation: { Args: { p_affiliation: string; p_reason: string }; Returns: undefined }
      create_student_group: {
        Args: { p_name: string; p_description: string; p_city: string; p_topic: string }
        Returns: string
      }
      remove_student_group_member: {
        Args: { p_group_id: string; p_user_id: string }
        Returns: undefined
      }
      restore_student_group_member: {
        Args: { p_group_id: string; p_user_id: string }
        Returns: undefined
      }
      send_student_group_message: {
        Args: { p_group_id: string; p_body: string }
        Returns: string
      }
      save_student_listing: {
        Args: {
          p_bills_included: boolean
          p_city: string
          p_condition: Database["public"]["Enums"]["marketplace_condition"]
          p_description: string
          p_furnished: boolean
          p_housing_type: string
          p_id: string | null
          p_kind: Database["public"]["Enums"]["listing_kind"]
          p_price_cents: number
          p_title: string
        }
        Returns: string
      }
      start_listing_conversation: {
        Args: { p_listing_id: string }
        Returns: string
      }
    }
    Enums: {
      account_kind: "student" | "employer" | "partner"
      content_audience: "verified_students" | "members"
      institution_domain_policy: "students" | "mixed" | "staff"
      application_status: "submitted" | "reviewing" | "accepted" | "rejected"
      benefit_type: "discount" | "subsidy" | "freebie" | "cashback"
      listing_kind: "housing" | "marketplace" | "trip" | "job" | "event"
      listing_status: "draft" | "active" | "reserved" | "closed"
      marketplace_condition: "new" | "like_new" | "good" | "fair"
      report_reason:
        | "spam"
        | "fraud"
        | "harassment"
        | "unsafe"
        | "prohibited"
        | "other"
      student_verification_status:
        | "unverified"
        | "pending"
        | "verified"
        | "rejected"
      workplace_mode: "onsite" | "hybrid" | "remote"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      account_kind: ["student", "employer", "partner"],
      content_audience: ["verified_students", "members"],
      institution_domain_policy: ["students", "mixed", "staff"],
      application_status: ["submitted", "reviewing", "accepted", "rejected"],
      benefit_type: ["discount", "subsidy", "freebie", "cashback"],
      listing_kind: ["housing", "marketplace", "trip", "job", "event"],
      listing_status: ["draft", "active", "reserved", "closed"],
      marketplace_condition: ["new", "like_new", "good", "fair"],
      report_reason: [
        "spam",
        "fraud",
        "harassment",
        "unsafe",
        "prohibited",
        "other",
      ],
      student_verification_status: [
        "unverified",
        "pending",
        "verified",
        "rejected",
      ],
      workplace_mode: ["onsite", "hybrid", "remote"],
    },
  },
} as const
