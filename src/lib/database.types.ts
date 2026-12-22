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
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      billing_charges: {
        Row: {
          amount: number
          billing_month: string
          booking_id: string
          charged_at: string
          id: string
          invoice_id: string | null
          kind: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          billing_month: string
          booking_id: string
          charged_at?: string
          id?: string
          invoice_id?: string | null
          kind: string
          venue_id: string
        }
        Update: {
          amount?: number
          billing_month?: string
          booking_id?: string
          charged_at?: string
          id?: string
          invoice_id?: string | null
          kind?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_charges_booking_fkey"
            columns: ["venue_id", "booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "billing_charges_invoice_fkey"
            columns: ["venue_id", "invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "billing_charges_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      blackouts: {
        Row: {
          court_id: string | null
          created_at: string
          created_by: string | null
          ends_at: string
          id: string
          reason: string
          starts_at: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          court_id?: string | null
          created_at?: string
          created_by?: string | null
          ends_at: string
          id?: string
          reason?: string
          starts_at: string
          venue_id: string
        }
        Update: {
          court_id?: string | null
          created_at?: string
          created_by?: string | null
          ends_at?: string
          id?: string
          reason?: string
          starts_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "blackouts_court_id_fkey"
            columns: ["venue_id", "court_id"]
            isOneToOne: false
            referencedRelation: "courts"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "blackouts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blackouts_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_changes: {
        Row: {
          booking_id: string
          changed_at: string
          changed_by: string | null
          continuation_id: string | null
          id: string
          new_court_id: string
          new_during: unknown
          old_court_id: string
          old_during: unknown
          reason: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          changed_at?: string
          changed_by?: string | null
          continuation_id?: string | null
          id?: string
          new_court_id: string
          new_during: unknown
          old_court_id: string
          old_during: unknown
          reason: string
          venue_id: string
        }
        Update: {
          booking_id?: string
          changed_at?: string
          changed_by?: string | null
          continuation_id?: string | null
          id?: string
          new_court_id?: string
          new_during?: unknown
          old_court_id?: string
          old_during?: unknown
          reason?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_changes_booking_id_fkey"
            columns: ["venue_id", "booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "booking_changes_changed_by_fkey"
            columns: ["changed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_changes_continuation_id_fkey"
            columns: ["venue_id", "continuation_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "booking_changes_new_court_id_fkey"
            columns: ["venue_id", "new_court_id"]
            isOneToOne: false
            referencedRelation: "courts"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "booking_changes_old_court_id_fkey"
            columns: ["venue_id", "old_court_id"]
            isOneToOne: false
            referencedRelation: "courts"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "booking_changes_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_extras: {
        Row: {
          amount: number
          booking_id: string
          created_at: string
          extra_id: string
          id: string
          name: string
          price: number
          price_unit: string
          quantity: number
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          booking_id: string
          created_at?: string
          extra_id: string
          id?: string
          name: string
          price: number
          price_unit: string
          quantity: number
          venue_id: string
        }
        Update: {
          amount?: number
          booking_id?: string
          created_at?: string
          extra_id?: string
          id?: string
          name?: string
          price?: number
          price_unit?: string
          quantity?: number
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_extras_booking_fkey"
            columns: ["venue_id", "booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "booking_extras_extra_fkey"
            columns: ["venue_id", "extra_id"]
            isOneToOne: false
            referencedRelation: "venue_extras"
            referencedColumns: ["venue_id", "id"]
          },
        ]
      }
      booking_groups: {
        Row: {
          created_at: string
          id: string
          lead_booking_id: string | null
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          lead_booking_id?: string | null
          venue_id: string
        }
        Update: {
          created_at?: string
          id?: string
          lead_booking_id?: string | null
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_groups_lead_fkey"
            columns: ["venue_id", "lead_booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "booking_groups_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          amount_due: number
          booking_fee: number
          booking_group_id: string | null
          cancel_reason: string | null
          cancelled_at: string | null
          cancelled_by: string | null
          cancelled_by_venue: boolean
          confirmed_at: string | null
          court_id: string
          created_at: string
          created_by: string | null
          during: unknown
          expires_at: string | null
          extras_amount: number
          guest_email: string | null
          guest_name: string
          guest_phone: string | null
          guest_token_hash: string | null
          id: string
          parent_booking_id: string | null
          rebooked_from: string | null
          reference_code: string
          rejection_count: number
          source: Database["public"]["Enums"]["booking_source"]
          status: Database["public"]["Enums"]["booking_status"]
          total_amount: number
          updated_at: string
          user_id: string | null
          venue_id: string
          waiver_accepted_at: string | null
          waiver_text: string | null
        }
        ComputedFields: never
        Insert: {
          amount_due?: never
          booking_fee?: number
          booking_group_id?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_venue?: boolean
          confirmed_at?: string | null
          court_id: string
          created_at?: string
          created_by?: string | null
          during: unknown
          expires_at?: string | null
          extras_amount?: number
          guest_email?: string | null
          guest_name: string
          guest_phone?: string | null
          guest_token_hash?: string | null
          id?: string
          parent_booking_id?: string | null
          rebooked_from?: string | null
          reference_code: string
          rejection_count?: number
          source?: Database["public"]["Enums"]["booking_source"]
          status?: Database["public"]["Enums"]["booking_status"]
          total_amount: number
          updated_at?: string
          user_id?: string | null
          venue_id: string
          waiver_accepted_at?: string | null
          waiver_text?: string | null
        }
        Update: {
          amount_due?: never
          booking_fee?: number
          booking_group_id?: string | null
          cancel_reason?: string | null
          cancelled_at?: string | null
          cancelled_by?: string | null
          cancelled_by_venue?: boolean
          confirmed_at?: string | null
          court_id?: string
          created_at?: string
          created_by?: string | null
          during?: unknown
          expires_at?: string | null
          extras_amount?: number
          guest_email?: string | null
          guest_name?: string
          guest_phone?: string | null
          guest_token_hash?: string | null
          id?: string
          parent_booking_id?: string | null
          rebooked_from?: string | null
          reference_code?: string
          rejection_count?: number
          source?: Database["public"]["Enums"]["booking_source"]
          status?: Database["public"]["Enums"]["booking_status"]
          total_amount?: number
          updated_at?: string
          user_id?: string | null
          venue_id?: string
          waiver_accepted_at?: string | null
          waiver_text?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bookings_booking_group_fkey"
            columns: ["venue_id", "booking_group_id"]
            isOneToOne: false
            referencedRelation: "booking_groups"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "bookings_cancelled_by_fkey"
            columns: ["cancelled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_court_id_fkey"
            columns: ["venue_id", "court_id"]
            isOneToOne: false
            referencedRelation: "courts"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "bookings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_parent_booking_id_fkey"
            columns: ["venue_id", "parent_booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "bookings_rebooked_from_fkey"
            columns: ["rebooked_from"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      court_open_periods: {
        Row: {
          court_id: string
          created_at: string
          day_of_week: number
          end_minute: number
          id: string
          start_minute: number
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          court_id: string
          created_at?: string
          day_of_week: number
          end_minute: number
          id?: string
          start_minute: number
          venue_id: string
        }
        Update: {
          court_id?: string
          created_at?: string
          day_of_week?: number
          end_minute?: number
          id?: string
          start_minute?: number
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "court_open_periods_venue_id_court_id_fkey"
            columns: ["venue_id", "court_id"]
            isOneToOne: false
            referencedRelation: "courts"
            referencedColumns: ["venue_id", "id"]
          },
        ]
      }
      court_photos: {
        Row: {
          court_id: string
          created_at: string
          id: string
          path: string
          sort_order: number
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          court_id: string
          created_at?: string
          id?: string
          path: string
          sort_order: number
          venue_id: string
        }
        Update: {
          court_id?: string
          created_at?: string
          id?: string
          path?: string
          sort_order?: number
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "court_photos_court_id_fkey"
            columns: ["venue_id", "court_id"]
            isOneToOne: false
            referencedRelation: "courts"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "court_photos_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      court_promo_courts: {
        Row: {
          court_id: string
          promo_id: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          court_id: string
          promo_id: string
          venue_id: string
        }
        Update: {
          court_id?: string
          promo_id?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "court_promo_courts_court_fkey"
            columns: ["venue_id", "court_id"]
            isOneToOne: false
            referencedRelation: "courts"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "court_promo_courts_promo_fkey"
            columns: ["venue_id", "promo_id"]
            isOneToOne: false
            referencedRelation: "court_promos"
            referencedColumns: ["venue_id", "id"]
          },
        ]
      }
      court_promos: {
        Row: {
          created_at: string
          days_of_week: number[]
          end_hour: number
          ends_on: string
          id: string
          is_active: boolean
          label: string
          price: number
          start_hour: number
          starts_on: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          days_of_week: number[]
          end_hour: number
          ends_on: string
          id?: string
          is_active?: boolean
          label: string
          price: number
          start_hour: number
          starts_on: string
          venue_id: string
        }
        Update: {
          created_at?: string
          days_of_week?: number[]
          end_hour?: number
          ends_on?: string
          id?: string
          is_active?: boolean
          label?: string
          price?: number
          start_hour?: number
          starts_on?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "court_promos_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      court_rates: {
        Row: {
          court_id: string
          day_of_week: number
          price: number
          start_hour: number
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          court_id: string
          day_of_week: number
          price: number
          start_hour: number
          venue_id: string
        }
        Update: {
          court_id?: string
          day_of_week?: number
          price?: number
          start_hour?: number
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "court_rates_court_id_fkey"
            columns: ["venue_id", "court_id"]
            isOneToOne: false
            referencedRelation: "courts"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "court_rates_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      court_schedule_modes: {
        Row: {
          court_id: string
          schedule_mode: string
          schedule_revision: number
          updated_at: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          court_id: string
          schedule_mode?: string
          schedule_revision?: number
          updated_at?: string
          venue_id: string
        }
        Update: {
          court_id?: string
          schedule_mode?: string
          schedule_revision?: number
          updated_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "court_schedule_modes_venue_id_court_id_fkey"
            columns: ["venue_id", "court_id"]
            isOneToOne: true
            referencedRelation: "courts"
            referencedColumns: ["venue_id", "id"]
          },
        ]
      }
      courts: {
        Row: {
          created_at: string
          default_hourly_rate: number
          description: string
          id: string
          is_active: boolean
          name: string
          sort_order: number
          sport: Database["public"]["Enums"]["sport"]
          updated_at: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          default_hourly_rate: number
          description?: string
          id?: string
          is_active?: boolean
          name: string
          sort_order?: number
          sport: Database["public"]["Enums"]["sport"]
          updated_at?: string
          venue_id: string
        }
        Update: {
          created_at?: string
          default_hourly_rate?: number
          description?: string
          id?: string
          is_active?: boolean
          name?: string
          sort_order?: number
          sport?: Database["public"]["Enums"]["sport"]
          updated_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "courts_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      email_outbox: {
        Row: {
          attempts: number
          booking_id: string
          change_id: string | null
          created_at: string
          data: NonNullable<Json>
          for_guest: boolean
          id: string
          kind: Database["public"]["Enums"]["email_kind"]
          last_error: string | null
          locked_until: string | null
          next_attempt_at: string
          payment_id: string | null
          sent_at: string | null
          status: Database["public"]["Enums"]["email_status"]
          to_email: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          booking_id: string
          change_id?: string | null
          created_at?: string
          data: NonNullable<Json>
          for_guest: boolean
          id?: string
          kind: Database["public"]["Enums"]["email_kind"]
          last_error?: string | null
          locked_until?: string | null
          next_attempt_at?: string
          payment_id?: string | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["email_status"]
          to_email: string
          venue_id: string
        }
        Update: {
          attempts?: number
          booking_id?: string
          change_id?: string | null
          created_at?: string
          data?: NonNullable<Json>
          for_guest?: boolean
          id?: string
          kind?: Database["public"]["Enums"]["email_kind"]
          last_error?: string | null
          locked_until?: string | null
          next_attempt_at?: string
          payment_id?: string | null
          sent_at?: string | null
          status?: Database["public"]["Enums"]["email_status"]
          to_email?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_outbox_booking_id_fkey"
            columns: ["venue_id", "booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "email_outbox_change_id_fkey"
            columns: ["venue_id", "change_id"]
            isOneToOne: false
            referencedRelation: "booking_changes"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "email_outbox_payment_id_fkey"
            columns: ["venue_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "email_outbox_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      guest_link_tokens: {
        Row: {
          booking_id: string
          created_at: string
          token_hash: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          created_at?: string
          token_hash: string
          venue_id: string
        }
        Update: {
          booking_id?: string
          created_at?: string
          token_hash?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "guest_link_tokens_booking_id_fkey"
            columns: ["venue_id", "booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "guest_link_tokens_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_sends: {
        Row: {
          created_at: string
          id: string
          invoice_id: string
          kind: string
          provider_id: string | null
          recipients: string[]
          sent_by: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          invoice_id: string
          kind: string
          provider_id?: string | null
          recipients: string[]
          sent_by: string
        }
        Update: {
          created_at?: string
          id?: string
          invoice_id?: string
          kind?: string
          provider_id?: string | null
          recipients?: string[]
          sent_by?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_sends_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          billing_month: string
          created_at: string
          id: string
          paid_at: string | null
          paid_method: string | null
          paid_reference: string | null
          sent_at: string | null
          status: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          billing_month: string
          created_at?: string
          id?: string
          paid_at?: string | null
          paid_method?: string | null
          paid_reference?: string | null
          sent_at?: string | null
          status?: string
          venue_id: string
        }
        Update: {
          billing_month?: string
          created_at?: string
          id?: string
          paid_at?: string | null
          paid_method?: string | null
          paid_reference?: string | null
          sent_at?: string | null
          status?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      leads: {
        Row: {
          consented_at: string
          courts: number
          created_at: string
          email: string
          facebook: string | null
          first_name: string
          id: string
          last_name: string
          location: string
          message: string | null
          notes: string | null
          phone: string
          status: string
          updated_at: string
          venue_name: string
        }
        ComputedFields: never
        Insert: {
          consented_at: string
          courts: number
          created_at?: string
          email: string
          facebook?: string | null
          first_name: string
          id?: string
          last_name: string
          location: string
          message?: string | null
          notes?: string | null
          phone: string
          status?: string
          updated_at?: string
          venue_name: string
        }
        Update: {
          consented_at?: string
          courts?: number
          created_at?: string
          email?: string
          facebook?: string | null
          first_name?: string
          id?: string
          last_name?: string
          location?: string
          message?: string | null
          notes?: string | null
          phone?: string
          status?: string
          updated_at?: string
          venue_name?: string
        }
        Relationships: []
      }
      live_stacks: {
        Row: {
          code: string
          courts: number
          created_at: string
          ended_at: string | null
          expires_at: string
          id: string
          open_play_session_id: string | null
          publish_count: number
          secret_hash: string
          snapshot: Json | null
          title: string | null
          updated_at: string
          venue_id: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          code: string
          courts: number
          created_at?: string
          ended_at?: string | null
          expires_at?: string
          id?: string
          open_play_session_id?: string | null
          publish_count?: number
          secret_hash: string
          snapshot?: Json | null
          title?: string | null
          updated_at?: string
          venue_id?: string | null
          version?: number
        }
        Update: {
          code?: string
          courts?: number
          created_at?: string
          ended_at?: string | null
          expires_at?: string
          id?: string
          open_play_session_id?: string | null
          publish_count?: number
          secret_hash?: string
          snapshot?: Json | null
          title?: string | null
          updated_at?: string
          venue_id?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "live_stacks_open_play_session_id_fkey"
            columns: ["open_play_session_id"]
            isOneToOne: false
            referencedRelation: "open_play_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "live_stacks_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      open_play_courts: {
        Row: {
          court_id: string
          during: unknown
          session_id: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          court_id: string
          during: unknown
          session_id: string
          venue_id: string
        }
        Update: {
          court_id?: string
          during?: unknown
          session_id?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "open_play_courts_court_id_fkey"
            columns: ["venue_id", "court_id"]
            isOneToOne: false
            referencedRelation: "courts"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "open_play_courts_session_id_fkey"
            columns: ["venue_id", "session_id"]
            isOneToOne: false
            referencedRelation: "open_play_sessions"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "open_play_courts_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      open_play_sessions: {
        Row: {
          created_at: string
          created_by: string | null
          details: string
          ends_at: string
          id: string
          links: NonNullable<Json>
          starts_at: string
          title: string
          updated_at: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          details?: string
          ends_at: string
          id?: string
          links?: NonNullable<Json>
          starts_at: string
          title: string
          updated_at?: string
          venue_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          details?: string
          ends_at?: string
          id?: string
          links?: NonNullable<Json>
          starts_at?: string
          title?: string
          updated_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "open_play_sessions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "open_play_sessions_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      operating_hours: {
        Row: {
          close_time: string
          day_of_week: number
          is_closed: boolean
          open_time: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          close_time: string
          day_of_week: number
          is_closed?: boolean
          open_time: string
          venue_id: string
        }
        Update: {
          close_time?: string
          day_of_week?: number
          is_closed?: boolean
          open_time?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "operating_hours_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      payments: {
        Row: {
          amount: number
          booking_id: string
          id: string
          method: Database["public"]["Enums"]["payment_method"]
          paid_with: string | null
          payment_account_id: string | null
          proof_deleted_at: string | null
          provider_checkout_id: string | null
          provider_event_id: string | null
          provider_payment_id: string | null
          provider_source: string | null
          recorded_by: string | null
          reference_number: string | null
          review_note: string | null
          review_status: Database["public"]["Enums"]["payment_review_status"]
          reviewed_at: string | null
          reviewed_by: string | null
          storage_path: string | null
          submitted_at: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          booking_id: string
          id?: string
          method: Database["public"]["Enums"]["payment_method"]
          paid_with?: string | null
          payment_account_id?: string | null
          proof_deleted_at?: string | null
          provider_checkout_id?: string | null
          provider_event_id?: string | null
          provider_payment_id?: string | null
          provider_source?: string | null
          recorded_by?: string | null
          reference_number?: string | null
          review_note?: string | null
          review_status?: Database["public"]["Enums"]["payment_review_status"]
          reviewed_at?: string | null
          reviewed_by?: string | null
          storage_path?: string | null
          submitted_at?: string
          venue_id: string
        }
        Update: {
          amount?: number
          booking_id?: string
          id?: string
          method?: Database["public"]["Enums"]["payment_method"]
          paid_with?: string | null
          payment_account_id?: string | null
          proof_deleted_at?: string | null
          provider_checkout_id?: string | null
          provider_event_id?: string | null
          provider_payment_id?: string | null
          provider_source?: string | null
          recorded_by?: string | null
          reference_number?: string | null
          review_note?: string | null
          review_status?: Database["public"]["Enums"]["payment_review_status"]
          reviewed_at?: string | null
          reviewed_by?: string | null
          storage_path?: string | null
          submitted_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payments_booking_id_fkey"
            columns: ["venue_id", "booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "payments_payment_account_id_fkey"
            columns: ["venue_id", "payment_account_id"]
            isOneToOne: false
            referencedRelation: "venue_payment_accounts"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "payments_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payments_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      paymongo_checkouts: {
        Row: {
          amount_centavos: number
          booking_group_id: string | null
          booking_id: string
          checkout_id: string
          checkout_url: string
          created_at: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          amount_centavos: number
          booking_group_id?: string | null
          booking_id: string
          checkout_id: string
          checkout_url: string
          created_at?: string
          venue_id: string
        }
        Update: {
          amount_centavos?: number
          booking_group_id?: string | null
          booking_id?: string
          checkout_id?: string
          checkout_url?: string
          created_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "paymongo_checkouts_booking_group_fkey"
            columns: ["venue_id", "booking_group_id"]
            isOneToOne: false
            referencedRelation: "booking_groups"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "paymongo_checkouts_booking_id_fkey"
            columns: ["venue_id", "booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "paymongo_checkouts_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_admins: {
        Row: {
          user_id: string
        }
        ComputedFields: never
        Insert: {
          user_id: string
        }
        Update: {
          user_id?: string
        }
        Relationships: []
      }
      platform_payment_accounts: {
        Row: {
          account_name: string
          account_number: string
          created_at: string
          id: string
          label: string
          position: number
          qr_path: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_name?: string
          account_number?: string
          created_at?: string
          id?: string
          label: string
          position?: number
          qr_path?: string | null
          updated_at?: string
        }
        Update: {
          account_name?: string
          account_number?: string
          created_at?: string
          id?: string
          label?: string
          position?: number
          qr_path?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      platform_pricing: {
        Row: {
          booking_fee: number
          id: boolean
          invoice_grace_days: number
        }
        ComputedFields: never
        Insert: {
          booking_fee: number
          id?: boolean
          invoice_grace_days?: number
        }
        Update: {
          booking_fee?: number
          id?: boolean
          invoice_grace_days?: number
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          full_name: string | null
          id: string
          phone: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          full_name?: string | null
          id: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          full_name?: string | null
          id?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      refunds: {
        Row: {
          amount: number
          booking_id: string
          created_at: string
          id: string
          method: Database["public"]["Enums"]["payment_method"] | null
          note: string | null
          payment_id: string
          reason: string | null
          recorded_by: string | null
          settled_on: string | null
          status: Database["public"]["Enums"]["refund_status"]
          updated_at: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          booking_id: string
          created_at?: string
          id?: string
          method?: Database["public"]["Enums"]["payment_method"] | null
          note?: string | null
          payment_id: string
          reason?: string | null
          recorded_by?: string | null
          settled_on?: string | null
          status?: Database["public"]["Enums"]["refund_status"]
          updated_at?: string
          venue_id: string
        }
        Update: {
          amount?: number
          booking_id?: string
          created_at?: string
          id?: string
          method?: Database["public"]["Enums"]["payment_method"] | null
          note?: string | null
          payment_id?: string
          reason?: string | null
          recorded_by?: string | null
          settled_on?: string | null
          status?: Database["public"]["Enums"]["refund_status"]
          updated_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "refunds_booking_fkey"
            columns: ["venue_id", "booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "refunds_payment_fkey"
            columns: ["venue_id", "payment_id"]
            isOneToOne: false
            referencedRelation: "payments"
            referencedColumns: ["venue_id", "id"]
          },
          {
            foreignKeyName: "refunds_recorded_by_fkey"
            columns: ["recorded_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "refunds_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      reviews: {
        Row: {
          approved: boolean
          consented_at: string
          created_at: string
          id: string
          name: string
          quote: string
          rating: number
          role: string
          venue: string | null
        }
        ComputedFields: never
        Insert: {
          approved?: boolean
          consented_at: string
          created_at?: string
          id?: string
          name: string
          quote: string
          rating: number
          role: string
          venue?: string | null
        }
        Update: {
          approved?: boolean
          consented_at?: string
          created_at?: string
          id?: string
          name?: string
          quote?: string
          rating?: number
          role?: string
          venue?: string | null
        }
        Relationships: []
      }
      venue_amenities: {
        Row: {
          builtin_key: string | null
          created_at: string
          custom_name: string | null
          id: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          builtin_key?: string | null
          created_at?: string
          custom_name?: string | null
          id?: string
          venue_id: string
        }
        Update: {
          builtin_key?: string | null
          created_at?: string
          custom_name?: string | null
          id?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_amenities_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_extras: {
        Row: {
          active: boolean
          created_at: string
          id: string
          name: string
          price: number
          price_unit: string
          sort_order: number
          sports: Database["public"]["Enums"]["sport"][] | null
          stock: number | null
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          created_at?: string
          id?: string
          name: string
          price: number
          price_unit: string
          sort_order?: number
          sports?: Database["public"]["Enums"]["sport"][] | null
          stock?: number | null
          venue_id: string
        }
        Update: {
          active?: boolean
          created_at?: string
          id?: string
          name?: string
          price?: number
          price_unit?: string
          sort_order?: number
          sports?: Database["public"]["Enums"]["sport"][] | null
          stock?: number | null
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_extras_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_info_sections: {
        Row: {
          body: string
          created_at: string
          id: string
          sort_order: number
          title: string
          updated_at: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          created_at?: string
          id?: string
          sort_order?: number
          title: string
          updated_at?: string
          venue_id: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          sort_order?: number
          title?: string
          updated_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_info_sections_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_members: {
        Row: {
          role: string
          user_id: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          role: string
          user_id: string
          venue_id: string
        }
        Update: {
          role?: string
          user_id?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_members_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_open_periods: {
        Row: {
          created_at: string
          day_of_week: number
          end_minute: number
          id: string
          start_minute: number
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day_of_week: number
          end_minute: number
          id?: string
          start_minute: number
          venue_id: string
        }
        Update: {
          created_at?: string
          day_of_week?: number
          end_minute?: number
          id?: string
          start_minute?: number
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_open_periods_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_payment_accounts: {
        Row: {
          account_name: string
          account_number: string
          created_at: string
          id: string
          label: string
          position: number
          qr_path: string | null
          updated_at: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          account_name?: string
          account_number?: string
          created_at?: string
          id?: string
          label: string
          position?: number
          qr_path?: string | null
          updated_at?: string
          venue_id: string
        }
        Update: {
          account_name?: string
          account_number?: string
          created_at?: string
          id?: string
          label?: string
          position?: number
          qr_path?: string | null
          updated_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_payment_accounts_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_schedule_state: {
        Row: {
          schedule_revision: number
          schedule_v2_active: boolean
          updated_at: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          schedule_revision?: number
          schedule_v2_active?: boolean
          updated_at?: string
          venue_id: string
        }
        Update: {
          schedule_revision?: number
          schedule_v2_active?: boolean
          updated_at?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_schedule_state_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: true
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_settings: {
        Row: {
          address: string
          banner_alt: string | null
          banner_path: string | null
          booking_window_days: number
          cancel_cutoff_hours: number
          city: string
          currency: string
          logo_path: string | null
          maps_url: string
          max_rejections: number
          name: string
          online_payments_enabled: boolean
          payment_hold_minutes: number
          payment_instructions: string
          showcase_opt_in: boolean
          slot_minutes: number
          sport_order: Database["public"]["Enums"]["sport"][]
          theme: string
          timezone: string
          updated_at: string
          venue_id: string
          waiver_text: string
          walk_ins_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          address?: string
          banner_alt?: string | null
          banner_path?: string | null
          booking_window_days?: number
          cancel_cutoff_hours?: number
          city?: string
          currency?: string
          logo_path?: string | null
          maps_url?: string
          max_rejections?: number
          name: string
          online_payments_enabled?: boolean
          payment_hold_minutes?: number
          payment_instructions?: string
          showcase_opt_in?: boolean
          slot_minutes?: number
          sport_order?: Database["public"]["Enums"]["sport"][]
          theme?: string
          timezone?: string
          updated_at?: string
          venue_id: string
          waiver_text?: string
          walk_ins_enabled?: boolean
        }
        Update: {
          address?: string
          banner_alt?: string | null
          banner_path?: string | null
          booking_window_days?: number
          cancel_cutoff_hours?: number
          city?: string
          currency?: string
          logo_path?: string | null
          maps_url?: string
          max_rejections?: number
          name?: string
          online_payments_enabled?: boolean
          payment_hold_minutes?: number
          payment_instructions?: string
          showcase_opt_in?: boolean
          slot_minutes?: number
          sport_order?: Database["public"]["Enums"]["sport"][]
          theme?: string
          timezone?: string
          updated_at?: string
          venue_id?: string
          waiver_text?: string
          walk_ins_enabled?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "venue_settings_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: true
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venue_social_links: {
        Row: {
          platform: Database["public"]["Enums"]["venue_social_platform"]
          updated_at: string
          url: string
          venue_id: string
        }
        ComputedFields: never
        Insert: {
          platform: Database["public"]["Enums"]["venue_social_platform"]
          updated_at?: string
          url: string
          venue_id: string
        }
        Update: {
          platform?: Database["public"]["Enums"]["venue_social_platform"]
          updated_at?: string
          url?: string
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_social_links_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["id"]
          },
        ]
      }
      venues: {
        Row: {
          created_at: string
          id: string
          protected: boolean
          showcase_approved: boolean
          slug: string
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          protected?: boolean
          showcase_approved?: boolean
          slug: string
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          protected?: boolean
          showcase_approved?: boolean
          slug?: string
          status?: string
        }
        Relationships: []
      }
    }
    Views: {
      public_venues: {
        Row: {
          city: string | null
          logo_url: string | null
          name: string | null
          slug: string | null
        }
        ComputedFields: never
        Relationships: []
      }
    }
    Functions: {
      cancel_booking: {
        Args: {
          p_booking_id?: string
          p_reason?: string
          p_reference_code?: string
          p_token?: string
        }
        Returns: Database["public"]["Enums"]["booking_status"]
      }
      claim_email_outbox: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          booking_id: string
          booking_starts_at: string
          booking_status: Database["public"]["Enums"]["booking_status"]
          data: Json
          for_guest: boolean
          id: string
          kind: Database["public"]["Enums"]["email_kind"]
          to_email: string
        }[]
      }
      claim_guest_bookings: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      claim_guest_link_email: {
        Args: { p_reference_code: string; p_token: string }
        Returns: {
          attempts: number
          booking_id: string
          data: Json
          id: string
          reference_code: string
          to_email: string
        }[]
      }
      claim_owner_alerts: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          id: string
          proofs_waiting: number
          refunds_owed: number
          to_email: string
          venue_id: string
          venue_name: string
          venue_slug: string
        }[]
      }
      claim_venue_file_cleanup: { Args: { p_limit: number }; Returns: Json }
      create_booking: {
        Args: {
          p_court_id: string
          p_extras?: Json
          p_guest_email?: string
          p_guest_name?: string
          p_guest_phone?: string
          p_rebook_of_reference?: string
          p_slots: number
          p_start: string
          p_waiver_accepted?: boolean
        }
        Returns: {
          guest_token: string
          id: string
          reference_code: string
        }[]
      }
      create_booking_group: {
        Args: {
          p_extras?: Json
          p_guest_email?: string
          p_guest_name?: string
          p_guest_phone?: string
          p_items: Json
          p_waiver_accepted?: boolean
        }
        Returns: {
          booking_group_id: string
          court_id: string
          guest_token: string
          id: string
          reference_code: string
        }[]
      }
      create_open_play: {
        Args: {
          p_court_ids: string[]
          p_details?: string
          p_end: string
          p_links?: Json
          p_start: string
          p_title: string
        }
        Returns: string
      }
      create_site_live_stack: {
        Args: { p_courts: number; p_title: string }
        Returns: Json
      }
      create_venue: {
        Args: { p_name: string; p_slug: string; p_timezone: string }
        Returns: string
      }
      create_venue_live_stack: {
        Args: { p_open_play_session_id: string }
        Returns: Json
      }
      create_walk_in: {
        Args: {
          p_amount?: number
          p_court_id: string
          p_method?: Database["public"]["Enums"]["payment_method"]
          p_name: string
          p_phone?: string
          p_reference_number?: string
          p_slots: number
          p_start: string
        }
        Returns: {
          id: string
          reference_code: string
        }[]
      }
      create_walk_in_group: {
        Args: {
          p_amount?: number
          p_items: Json
          p_method?: Database["public"]["Enums"]["payment_method"]
          p_name: string
          p_phone?: string
          p_reference_number?: string
        }
        Returns: {
          booking_group_id: string
          court_id: string
          id: string
          reference_code: string
        }[]
      }
      delete_court: { Args: { p_court_id: string }; Returns: undefined }
      delete_court_promo: { Args: { p_id: string }; Returns: undefined }
      delete_lead: { Args: { p_lead_id: string }; Returns: undefined }
      delete_open_play: { Args: { p_id: string }; Returns: undefined }
      delete_unused_venue: {
        Args: { p_confirm_slug: string; p_venue_id: string }
        Returns: Json
      }
      finish_email: {
        Args: { p_error?: string; p_id: string; p_outcome: string }
        Returns: Database["public"]["Enums"]["email_status"]
      }
      finish_owner_alert: {
        Args: { p_error?: string; p_id: string; p_outcome: string }
        Returns: Database["public"]["Enums"]["email_status"]
      }
      finish_proof_purge: { Args: { p_payment_ids: string[] }; Returns: number }
      finish_venue_file_cleanup: {
        Args: { p_error: string; p_id: string; p_ok: boolean }
        Returns: undefined
      }
      get_availability: {
        Args: { p_court_id?: string; p_date: string; p_venue_slug?: string }
        Returns: {
          block_key: string
          booker_first_name: string
          court_id: string
          open_play_session_id: string
          price: number
          promo_label: string
          slot_end: string
          slot_start: string
          status: string
        }[]
      }
      get_earnings: {
        Args: { p_from: string; p_to: string; p_venue_id?: string }
        Returns: Json
      }
      get_free_slot_counts: {
        Args: { p_from: string; p_to: string; p_venue_slug: string }
        Returns: {
          free_slots: number
          operating_date: string
          sport: Database["public"]["Enums"]["sport"]
        }[]
      }
      get_guest_booking: {
        Args: { p_reference_code: string; p_token: string }
        Returns: {
          amount_due: number
          booking_fee: number
          booking_group: Json
          cancel_reason: string
          cancelled_at: string
          cancelled_by_venue: boolean
          changes: Json
          continuations: Json
          court_id: string
          court_name: string
          created_at: string
          expires_at: string
          extras: Json
          extras_amount: number
          guest_email: string
          guest_name: string
          id: string
          parent_reference_code: string
          payment_instructions: string
          payments: Json
          reference_code: string
          refund: Json
          rejection_count: number
          slot_end: string
          slot_start: string
          sport: Database["public"]["Enums"]["sport"]
          status: Database["public"]["Enums"]["booking_status"]
          total_amount: number
          waiver_accepted_at: string
          waiver_text: string
        }[]
      }
      get_live_stack: { Args: { p_code: string }; Returns: Json }
      get_own_booking_refund: { Args: { p_booking_id: string }; Returns: Json }
      get_public_schedule: {
        Args: { p_venue_slug: string }
        Returns: {
          booking_end: string
          booking_start: string
          court_id: string
          operating_date: string
          period_end: string
          period_start: string
        }[]
      }
      get_schedule: { Args: { p_venue_id: string }; Returns: Json }
      get_staff_schedule: {
        Args: { p_date: string; p_venue_id: string }
        Returns: {
          court_id: string
          operating_date: string
          period_end: string
          period_start: string
        }[]
      }
      invoice_detail: { Args: { p_invoice_id: string }; Returns: Json }
      invoice_detail_page: {
        Args: { p_invoice_id: string; p_limit?: number; p_offset?: number }
        Returns: Json
      }
      invoices_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      invoices_page: {
        Args: {
          p_limit?: number
          p_month?: string
          p_offset?: number
          p_search?: string
          p_status?: string
        }
        Returns: Json
      }
      issue_guest_link: { Args: { p_booking_id: string }; Returns: string }
      list_proof_purge: {
        Args: { p_limit: number }
        Returns: {
          kind: string
          path: string
          payment_id: string
        }[]
      }
      mark_invoice_paid: {
        Args: { p_invoice_id: string; p_method: string; p_reference: string }
        Returns: undefined
      }
      mark_invoice_sent: { Args: { p_invoice_id: string }; Returns: undefined }
      paymongo_checkout_for: {
        Args: { p_booking_id: string }
        Returns: {
          checkout_id: string
          checkout_url: string
        }[]
      }
      preview_schedule_impact: {
        Args: {
          p_draft: Json
          p_from: string
          p_limit: number
          p_offset: number
          p_to: string
          p_venue_id: string
        }
        Returns: Json
      }
      proof_target: {
        Args: { p_reference_code: string; p_token: string; p_user_id: string }
        Returns: {
          amount_due: number
          booking_group_id: string
          booking_id: string
          group_amount_due: number
          lead_booking_id: string
          total_amount: number
        }[]
      }
      publish_live_stack: {
        Args: {
          p_code: string
          p_end?: boolean
          p_secret: string
          p_snapshot: Json
          p_version: number
        }
        Returns: Json
      }
      publish_venue: { Args: { p_venue_id: string }; Returns: undefined }
      reactivate_venue: { Args: { p_venue_id: string }; Returns: undefined }
      record_payment_proof: {
        Args: {
          p_account_id?: string
          p_amount: number
          p_booking_id: string
          p_method: Database["public"]["Enums"]["payment_method"]
          p_reference_number?: string
          p_storage_path: string
        }
        Returns: {
          payment_id: string
        }[]
      }
      record_paymongo_checkout: {
        Args: {
          p_amount_centavos: number
          p_booking_id: string
          p_checkout_id: string
          p_checkout_url: string
        }
        Returns: {
          checkout_id: string
          checkout_url: string
        }[]
      }
      record_paymongo_payment: {
        Args: {
          p_amount_centavos: number
          p_booking_id?: string
          p_checkout_id: string
          p_currency: string
          p_event_id: string
          p_payment_id: string
          p_source: string
        }
        Returns: {
          outcome: string
          payment_id: string
        }[]
      }
      reorder_court_photos: {
        Args: { p_court_id: string; p_ids: string[] }
        Returns: undefined
      }
      reorder_courts: {
        Args: { p_ids: string[]; p_sport: Database["public"]["Enums"]["sport"] }
        Returns: undefined
      }
      reorder_info_sections: {
        Args: { p_ids: string[]; p_venue_id?: string }
        Returns: undefined
      }
      reorder_payment_accounts: {
        Args: { p_ids: string[]; p_venue_id?: string }
        Returns: undefined
      }
      reorder_platform_payment_accounts: {
        Args: { p_ids: string[] }
        Returns: undefined
      }
      reschedule_booking: {
        Args: {
          p_booking_id: string
          p_from_start: string
          p_new_court_id: string
          p_new_start: string
          p_reason: string
        }
        Returns: {
          change_id: string
          continuation_id: string
          continuation_reference: string
        }[]
      }
      review_payment: {
        Args: { p_approve: boolean; p_booking_id: string; p_note?: string }
        Returns: {
          status: Database["public"]["Enums"]["booking_status"]
        }[]
      }
      save_court_promo: {
        Args: {
          p_court_ids: string[]
          p_days: number[]
          p_end_hour: number
          p_ends_on: string
          p_id: string
          p_is_active: boolean
          p_label: string
          p_price: number
          p_start_hour: number
          p_starts_on: string
        }
        Returns: string
      }
      save_schedule: {
        Args: {
          p_changes: Json
          p_expected_revision: number
          p_venue_id: string
        }
        Returns: Json
      }
      set_online_payments: {
        Args: { p_enabled: boolean; p_venue_id: string }
        Returns: undefined
      }
      set_operating_hours: {
        Args: { p_hours: Json; p_venue_id?: string }
        Returns: undefined
      }
      set_venue_showcase_approval: {
        Args: { p_approved: boolean; p_venue_id: string }
        Returns: undefined
      }
      set_walk_ins: {
        Args: { p_enabled: boolean; p_venue_id: string }
        Returns: undefined
      }
      statement_charges_page: {
        Args: {
          p_limit?: number
          p_month?: string
          p_offset?: number
          p_search?: string
          p_venue_id?: string
        }
        Returns: Json
      }
      statement_invoices_page: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_status?: string
          p_venue_id?: string
        }
        Returns: Json
      }
      statement_summary: {
        Args: { p_month?: string; p_venue_id?: string }
        Returns: Json
      }
      suspend_venue: { Args: { p_venue_id: string }; Returns: undefined }
      update_open_play: {
        Args: {
          p_court_ids: string[]
          p_details?: string
          p_end: string
          p_id: string
          p_links?: Json
          p_start: string
          p_title: string
        }
        Returns: string
      }
      update_refund: {
        Args: {
          p_amount?: number
          p_method?: Database["public"]["Enums"]["payment_method"]
          p_note?: string
          p_reason?: string
          p_refund_id: string
          p_settled_on?: string
          p_status: Database["public"]["Enums"]["refund_status"]
        }
        Returns: undefined
      }
      user_id_by_email: { Args: { p_email: string }; Returns: string }
      venue_deletion_preview: { Args: { p_venue_id: string }; Returns: Json }
      venue_setup_status: { Args: { p_venue_id: string }; Returns: Json }
      venue_statement: { Args: { p_venue_id?: string }; Returns: Json }
      venues_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      venues_page: {
        Args: {
          p_limit?: number
          p_offset?: number
          p_search?: string
          p_status?: string
        }
        Returns: Json
      }
    }
    Enums: {
      booking_source: "online" | "walk_in" | "moved"
      booking_status:
        | "pending_payment"
        | "payment_submitted"
        | "confirmed"
        | "expired"
        | "rejected"
        | "cancelled"
      email_kind:
        | "booking_created"
        | "payment_confirmed"
        | "proof_rejected"
        | "booking_cancelled"
        | "booking_rescheduled"
        | "booking_reminder"
      email_status: "pending" | "sending" | "sent" | "skipped" | "failed"
      payment_method:
        | "gcash"
        | "maya"
        | "bank_transfer"
        | "cash"
        | "paymongo"
        | "account"
      payment_review_status: "pending" | "approved" | "rejected"
      refund_status: "owed" | "settled" | "not_refunded"
      sport: "badminton" | "pickleball" | "basketball" | "tennis"
      venue_social_platform:
        | "facebook"
        | "instagram"
        | "tiktok"
        | "youtube"
        | "x"
        | "messenger"
        | "website"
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      booking_source: ["online", "walk_in", "moved"],
      booking_status: [
        "pending_payment",
        "payment_submitted",
        "confirmed",
        "expired",
        "rejected",
        "cancelled",
      ],
      email_kind: [
        "booking_created",
        "payment_confirmed",
        "proof_rejected",
        "booking_cancelled",
        "booking_rescheduled",
        "booking_reminder",
      ],
      email_status: ["pending", "sending", "sent", "skipped", "failed"],
      payment_method: [
        "gcash",
        "maya",
        "bank_transfer",
        "cash",
        "paymongo",
        "account",
      ],
      payment_review_status: ["pending", "approved", "rejected"],
      refund_status: ["owed", "settled", "not_refunded"],
      sport: ["badminton", "pickleball", "basketball", "tennis"],
      venue_social_platform: [
        "facebook",
        "instagram",
        "tiktok",
        "youtube",
        "x",
        "messenger",
        "website",
      ],
    },
  },
} as const
