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
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      ai_actions: {
        Row: {
          action_type: string
          created_at: string
          executed_at: string | null
          id: string
          insight_id: string
          payload: Json | null
          result: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          action_type: string
          created_at?: string
          executed_at?: string | null
          id?: string
          insight_id: string
          payload?: Json | null
          result?: string | null
          status?: string
        }
        Update: {
          action_type?: string
          created_at?: string
          executed_at?: string | null
          id?: string
          insight_id?: string
          payload?: Json | null
          result?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_actions_insight_id_fkey"
            columns: ["insight_id"]
            isOneToOne: false
            referencedRelation: "ai_insights"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_chat_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          role: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          role: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          role?: string
        }
        Relationships: []
      }
      ai_insight_messages: {
        Row: {
          content: string
          created_at: string
          id: string
          insight_id: string
          role: string
        }
        ComputedFields: never
        Insert: {
          content: string
          created_at?: string
          id?: string
          insight_id: string
          role: string
        }
        Update: {
          content?: string
          created_at?: string
          id?: string
          insight_id?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_insight_messages_insight_id_fkey"
            columns: ["insight_id"]
            isOneToOne: false
            referencedRelation: "ai_insights"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_insights: {
        Row: {
          area: string
          confidence: number
          created_at: string
          decision: Json | null
          description: string | null
          id: string
          impact: number
          risk: number
          severity: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          area: string
          confidence?: number
          created_at?: string
          decision?: Json | null
          description?: string | null
          id?: string
          impact?: number
          risk?: number
          severity?: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          area?: string
          confidence?: number
          created_at?: string
          decision?: Json | null
          description?: string | null
          id?: string
          impact?: number
          risk?: number
          severity?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      ai_policies: {
        Row: {
          area: string
          autopilot: boolean
          created_at: string
          id: string
          max_risk: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          area: string
          autopilot?: boolean
          created_at?: string
          id?: string
          max_risk?: number
          updated_at?: string
        }
        Update: {
          area?: string
          autopilot?: boolean
          created_at?: string
          id?: string
          max_risk?: number
          updated_at?: string
        }
        Relationships: []
      }
      amendoim_sealed_events: {
        Row: {
          created_at: string
          created_by: string | null
          event_key: string
          grams_delta: number
          grams_new: number
          grams_previous: number
          id: string
          movement_type: string
          new_balance: number
          notes: string | null
          previous_balance: number
          reference_id: string
          reference_type: string
          sacks: number
          storage_location_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          event_key: string
          grams_delta: number
          grams_new: number
          grams_previous: number
          id?: string
          movement_type: string
          new_balance: number
          notes?: string | null
          previous_balance: number
          reference_id: string
          reference_type: string
          sacks: number
          storage_location_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          event_key?: string
          grams_delta?: number
          grams_new?: number
          grams_previous?: number
          id?: string
          movement_type?: string
          new_balance?: number
          notes?: string | null
          previous_balance?: number
          reference_id?: string
          reference_type?: string
          sacks?: number
          storage_location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "amendoim_sealed_events_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: false
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      amendoim_sealed_stock: {
        Row: {
          sacks: number
          storage_location_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          sacks?: number
          storage_location_id: string
          updated_at?: string
        }
        Update: {
          sacks?: number
          storage_location_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "amendoim_sealed_stock_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: true
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      app_admin_capabilities: {
        Row: {
          active: boolean
          auth_user_id: string
          capability: string
          created_at: string
          granted_by_auth_user_id: string | null
          id: string
          revoked_at: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          auth_user_id: string
          capability: string
          created_at?: string
          granted_by_auth_user_id?: string | null
          id?: string
          revoked_at?: string | null
        }
        Update: {
          active?: boolean
          auth_user_id?: string
          capability?: string
          created_at?: string
          granted_by_auth_user_id?: string | null
          id?: string
          revoked_at?: string | null
        }
        Relationships: []
      }
      app_user_module_grant_audit: {
        Row: {
          actor_auth_user_id: string
          changed_at: string
          id: number
          new_module_keys: string[]
          old_module_keys: string[]
          target_auth_user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_auth_user_id: string
          changed_at?: string
          id?: never
          new_module_keys: string[]
          old_module_keys: string[]
          target_auth_user_id: string
        }
        Update: {
          actor_auth_user_id?: string
          changed_at?: string
          id?: never
          new_module_keys?: string[]
          old_module_keys?: string[]
          target_auth_user_id?: string
        }
        Relationships: []
      }
      app_user_module_grants: {
        Row: {
          auth_user_id: string
          created_at: string
          granted_by_auth_user_id: string
          module_key: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          created_at?: string
          granted_by_auth_user_id: string
          module_key: string
        }
        Update: {
          auth_user_id?: string
          created_at?: string
          granted_by_auth_user_id?: string
          module_key?: string
        }
        Relationships: []
      }
      app_users: {
        Row: {
          access_model: string
          auth_user_id: string | null
          avatar_url: string | null
          created_at: string
          email: string | null
          id: string
          is_active: boolean
          name: string
          role: string | null
        }
        ComputedFields: never
        Insert: {
          access_model?: string
          auth_user_id?: string | null
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          id?: string
          is_active?: boolean
          name: string
          role?: string | null
        }
        Update: {
          access_model?: string
          auth_user_id?: string | null
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          id?: string
          is_active?: boolean
          name?: string
          role?: string | null
        }
        Relationships: []
      }
      automation_logs: {
        Row: {
          action_result: Json | null
          id: string
          rule_id: string
          status: string
          task_id: string | null
          trigger_data: Json | null
          triggered_at: string
        }
        ComputedFields: never
        Insert: {
          action_result?: Json | null
          id?: string
          rule_id: string
          status?: string
          task_id?: string | null
          trigger_data?: Json | null
          triggered_at?: string
        }
        Update: {
          action_result?: Json | null
          id?: string
          rule_id?: string
          status?: string
          task_id?: string | null
          trigger_data?: Json | null
          triggered_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_logs_rule_id_fkey"
            columns: ["rule_id"]
            isOneToOne: false
            referencedRelation: "automation_rules"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_logs_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_rules: {
        Row: {
          action_config: NonNullable<Json>
          action_type: string
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          last_triggered_at: string | null
          name: string
          trigger_config: NonNullable<Json>
          trigger_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_config?: NonNullable<Json>
          action_type: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          last_triggered_at?: string | null
          name: string
          trigger_config?: NonNullable<Json>
          trigger_type: string
          updated_at?: string
        }
        Update: {
          action_config?: NonNullable<Json>
          action_type?: string
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          last_triggered_at?: string | null
          name?: string
          trigger_config?: NonNullable<Json>
          trigger_type?: string
          updated_at?: string
        }
        Relationships: []
      }
      campaign_applications: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          authenticated_identity_id: string
          completed_at: string | null
          completed_by: string | null
          created_at: string
          id: string
          idea_id: string
          metric_name: string
          metric_unit: string
          objective: string
          owner_user_id: string
          status: string
          success_definition: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          authenticated_identity_id?: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          idea_id: string
          metric_name: string
          metric_unit: string
          objective: string
          owner_user_id: string
          status?: string
          success_definition: string
          title: string
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          authenticated_identity_id?: string
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          id?: string
          idea_id?: string
          metric_name?: string
          metric_unit?: string
          objective?: string
          owner_user_id?: string
          status?: string
          success_definition?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_applications_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_applications_completed_by_fkey"
            columns: ["completed_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_applications_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "digital_ideas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_applications_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_evidence: {
        Row: {
          campaign_id: string
          created_at: string
          created_by: string
          description: string | null
          execution_id: string
          id: string
          kind: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          created_at?: string
          created_by: string
          description?: string | null
          execution_id: string
          id?: string
          kind?: string
          url?: string | null
        }
        Update: {
          campaign_id?: string
          created_at?: string
          created_by?: string
          description?: string | null
          execution_id?: string
          id?: string
          kind?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_evidence_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaign_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_evidence_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_evidence_execution_id_fkey"
            columns: ["execution_id"]
            isOneToOne: false
            referencedRelation: "campaign_executions"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_executions: {
        Row: {
          campaign_id: string
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          created_by: string
          id: string
          planned_at: string | null
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          created_by: string
          id?: string
          planned_at?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          campaign_id?: string
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          created_by?: string
          id?: string
          planned_at?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_executions_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaign_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_executions_confirmed_by_fkey"
            columns: ["confirmed_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_executions_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_learnings: {
        Row: {
          campaign_id: string
          content: string
          created_at: string
          created_by: string
          id: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          content: string
          created_at?: string
          created_by: string
          id?: string
        }
        Update: {
          campaign_id?: string
          content?: string
          created_at?: string
          created_by?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "campaign_learnings_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaign_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_learnings_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      campaign_metrics: {
        Row: {
          campaign_id: string
          created_at: string
          created_by: string
          execution_id: string | null
          id: string
          measured_at: string
          metric_name: string
          metric_unit: string
          metric_value: number
          note: string | null
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          created_at?: string
          created_by: string
          execution_id?: string | null
          id?: string
          measured_at?: string
          metric_name: string
          metric_unit: string
          metric_value: number
          note?: string | null
        }
        Update: {
          campaign_id?: string
          created_at?: string
          created_by?: string
          execution_id?: string | null
          id?: string
          measured_at?: string
          metric_name?: string
          metric_unit?: string
          metric_value?: number
          note?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "campaign_metrics_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "campaign_applications"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_metrics_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "campaign_metrics_execution_id_fkey"
            columns: ["execution_id"]
            isOneToOne: false
            referencedRelation: "campaign_executions"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_accounts: {
        Row: {
          created_at: string
          external_identifier: string | null
          id: string
          is_active: boolean
          metadata: NonNullable<Json>
          name: string
          platform_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          external_identifier?: string | null
          id?: string
          is_active?: boolean
          metadata?: NonNullable<Json>
          name: string
          platform_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          external_identifier?: string | null
          id?: string
          is_active?: boolean
          metadata?: NonNullable<Json>
          name?: string
          platform_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_accounts_platform_id_fkey"
            columns: ["platform_id"]
            isOneToOne: false
            referencedRelation: "digital_platforms"
            referencedColumns: ["id"]
          },
        ]
      }
      chocolate_sealed_events: {
        Row: {
          created_at: string
          created_by: string | null
          event_key: string
          id: string
          movement_type: string
          new_balance: number
          notes: string | null
          previous_balance: number
          reference_id: string | null
          reference_type: string
          sacks: number
          storage_location_id: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          event_key: string
          id?: string
          movement_type: string
          new_balance: number
          notes?: string | null
          previous_balance: number
          reference_id?: string | null
          reference_type: string
          sacks: number
          storage_location_id: string
          variant_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          event_key?: string
          id?: string
          movement_type?: string
          new_balance?: number
          notes?: string | null
          previous_balance?: number
          reference_id?: string | null
          reference_type?: string
          sacks?: number
          storage_location_id?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chocolate_sealed_events_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: false
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chocolate_sealed_events_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      chocolate_sealed_stock: {
        Row: {
          sacks: number
          storage_location_id: string
          updated_at: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          sacks?: number
          storage_location_id: string
          updated_at?: string
          variant_id: string
        }
        Update: {
          sacks?: number
          storage_location_id?: string
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chocolate_sealed_stock_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: false
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chocolate_sealed_stock_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      commercial_presentation_components: {
        Row: {
          id: string
          presentation_id: string
          product_id: string
          quantity: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          presentation_id: string
          product_id: string
          quantity: number
          variant_id: string
        }
        Update: {
          id?: string
          presentation_id?: string
          product_id?: string
          quantity?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "commercial_presentation_components_presentation_id_fkey"
            columns: ["presentation_id"]
            isOneToOne: false
            referencedRelation: "commercial_presentations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commercial_presentation_components_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commercial_presentation_components_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      commercial_presentations: {
        Row: {
          commercial_unit_label: string
          composition_mode: string
          conversion_factor: number
          created_at: string
          id: string
          is_active: boolean
          name: string
          notes: string | null
          product_id: string
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          commercial_unit_label: string
          composition_mode?: string
          conversion_factor: number
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          product_id: string
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          commercial_unit_label?: string
          composition_mode?: string
          conversion_factor?: number
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          product_id?: string
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "commercial_presentations_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "commercial_presentations_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_activities: {
        Row: {
          activity_type: string
          completed_at: string | null
          contact_id: string
          created_at: string
          description: string | null
          due_date: string | null
          id: string
          is_completed: boolean
          title: string
        }
        ComputedFields: never
        Insert: {
          activity_type?: string
          completed_at?: string | null
          contact_id: string
          created_at?: string
          description?: string | null
          due_date?: string | null
          id?: string
          is_completed?: boolean
          title: string
        }
        Update: {
          activity_type?: string
          completed_at?: string | null
          contact_id?: string
          created_at?: string
          description?: string | null
          due_date?: string | null
          id?: string
          is_completed?: boolean
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_activities_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_history: {
        Row: {
          contact_id: string
          created_at: string
          description: string
          event_code: string | null
          event_metadata: NonNullable<Json>
          event_type: string
          id: string
          interaction_date: string | null
          interaction_type: string
          new_value: string | null
          old_value: string | null
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          created_at?: string
          description: string
          event_code?: string | null
          event_metadata?: NonNullable<Json>
          event_type?: string
          id?: string
          interaction_date?: string | null
          interaction_type?: string
          new_value?: string | null
          old_value?: string | null
        }
        Update: {
          contact_id?: string
          created_at?: string
          description?: string
          event_code?: string | null
          event_metadata?: NonNullable<Json>
          event_type?: string
          id?: string
          interaction_date?: string | null
          interaction_type?: string
          new_value?: string | null
          old_value?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contact_history_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_tag_assignments: {
        Row: {
          contact_id: string
          created_at: string
          id: string
          tag_id: string
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          created_at?: string
          id?: string
          tag_id: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contact_tag_assignments_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contact_tag_assignments_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "contact_tags"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_tags: {
        Row: {
          color: string
          created_at: string
          id: string
          name: string
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          color?: string
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      contacts: {
        Row: {
          address: string | null
          address_complement: string | null
          address_number: string | null
          avg_load_percentage: number | null
          billing_address: string | null
          billing_city: string | null
          billing_complement: string | null
          billing_neighborhood: string | null
          billing_number: string | null
          billing_state: string | null
          billing_zip_code: string | null
          birth_date: string | null
          birthplace: string | null
          campaign_idea_id: string | null
          category: string | null
          city: string | null
          client_classification: string | null
          code: string | null
          commercial_opt_out: boolean
          company_name: string | null
          contact_info: string | null
          contact_people: Json | null
          contact_type: string | null
          converted_at: string | null
          created_at: string
          credit_limit_type: string | null
          credit_limit_value: number | null
          customer_since: string | null
          default_operation_nature: string | null
          document: string | null
          email: string | null
          fantasy_name: string | null
          father_cpf: string | null
          father_name: string | null
          fax: string | null
          funnel_status: string | null
          gender: string | null
          id: string
          is_active: boolean
          issuing_agency: string | null
          landline: string | null
          last_payment_date: string | null
          last_purchase_date: string | null
          lifetime_value: number
          lost_at: string | null
          lost_reason: string | null
          lost_reason_detail: string | null
          marital_status: string | null
          mobile: string | null
          mobile_carrier: string | null
          mother_cpf: string | null
          mother_name: string | null
          name: string
          neighborhood: string | null
          next_action_date: string | null
          next_action_text: string | null
          next_contact_date: string | null
          next_visit: string | null
          nfe_email: string | null
          notes: string | null
          origem_lead: string | null
          paid_orders_count: number
          payment_condition: string | null
          person_type: string | null
          phone: string | null
          phone_normalized: string | null
          photo_url: string | null
          profession: string | null
          rg: string | null
          sales_channels: Json | null
          salesperson: string | null
          skype: string | null
          state: string | null
          state_registration: string | null
          taxpayer_type: string | null
          temperatura_lead: string | null
          type: string
          ultimo_contato: string | null
          updated_at: string
          valor_estimado: number | null
          website: string | null
          whatsapp: string | null
          whatsapp_photo_synced_at: string | null
          zip_code: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          address_complement?: string | null
          address_number?: string | null
          avg_load_percentage?: number | null
          billing_address?: string | null
          billing_city?: string | null
          billing_complement?: string | null
          billing_neighborhood?: string | null
          billing_number?: string | null
          billing_state?: string | null
          billing_zip_code?: string | null
          birth_date?: string | null
          birthplace?: string | null
          campaign_idea_id?: string | null
          category?: string | null
          city?: string | null
          client_classification?: string | null
          code?: string | null
          commercial_opt_out?: boolean
          company_name?: string | null
          contact_info?: string | null
          contact_people?: Json | null
          contact_type?: string | null
          converted_at?: string | null
          created_at?: string
          credit_limit_type?: string | null
          credit_limit_value?: number | null
          customer_since?: string | null
          default_operation_nature?: string | null
          document?: string | null
          email?: string | null
          fantasy_name?: string | null
          father_cpf?: string | null
          father_name?: string | null
          fax?: string | null
          funnel_status?: string | null
          gender?: string | null
          id?: string
          is_active?: boolean
          issuing_agency?: string | null
          landline?: string | null
          last_payment_date?: string | null
          last_purchase_date?: string | null
          lifetime_value?: number
          lost_at?: string | null
          lost_reason?: string | null
          lost_reason_detail?: string | null
          marital_status?: string | null
          mobile?: string | null
          mobile_carrier?: string | null
          mother_cpf?: string | null
          mother_name?: string | null
          name: string
          neighborhood?: string | null
          next_action_date?: string | null
          next_action_text?: string | null
          next_contact_date?: string | null
          next_visit?: string | null
          nfe_email?: string | null
          notes?: string | null
          origem_lead?: string | null
          paid_orders_count?: number
          payment_condition?: string | null
          person_type?: string | null
          phone?: string | null
          phone_normalized?: string | null
          photo_url?: string | null
          profession?: string | null
          rg?: string | null
          sales_channels?: Json | null
          salesperson?: string | null
          skype?: string | null
          state?: string | null
          state_registration?: string | null
          taxpayer_type?: string | null
          temperatura_lead?: string | null
          type?: string
          ultimo_contato?: string | null
          updated_at?: string
          valor_estimado?: number | null
          website?: string | null
          whatsapp?: string | null
          whatsapp_photo_synced_at?: string | null
          zip_code?: string | null
        }
        Update: {
          address?: string | null
          address_complement?: string | null
          address_number?: string | null
          avg_load_percentage?: number | null
          billing_address?: string | null
          billing_city?: string | null
          billing_complement?: string | null
          billing_neighborhood?: string | null
          billing_number?: string | null
          billing_state?: string | null
          billing_zip_code?: string | null
          birth_date?: string | null
          birthplace?: string | null
          campaign_idea_id?: string | null
          category?: string | null
          city?: string | null
          client_classification?: string | null
          code?: string | null
          commercial_opt_out?: boolean
          company_name?: string | null
          contact_info?: string | null
          contact_people?: Json | null
          contact_type?: string | null
          converted_at?: string | null
          created_at?: string
          credit_limit_type?: string | null
          credit_limit_value?: number | null
          customer_since?: string | null
          default_operation_nature?: string | null
          document?: string | null
          email?: string | null
          fantasy_name?: string | null
          father_cpf?: string | null
          father_name?: string | null
          fax?: string | null
          funnel_status?: string | null
          gender?: string | null
          id?: string
          is_active?: boolean
          issuing_agency?: string | null
          landline?: string | null
          last_payment_date?: string | null
          last_purchase_date?: string | null
          lifetime_value?: number
          lost_at?: string | null
          lost_reason?: string | null
          lost_reason_detail?: string | null
          marital_status?: string | null
          mobile?: string | null
          mobile_carrier?: string | null
          mother_cpf?: string | null
          mother_name?: string | null
          name?: string
          neighborhood?: string | null
          next_action_date?: string | null
          next_action_text?: string | null
          next_contact_date?: string | null
          next_visit?: string | null
          nfe_email?: string | null
          notes?: string | null
          origem_lead?: string | null
          paid_orders_count?: number
          payment_condition?: string | null
          person_type?: string | null
          phone?: string | null
          phone_normalized?: string | null
          photo_url?: string | null
          profession?: string | null
          rg?: string | null
          sales_channels?: Json | null
          salesperson?: string | null
          skype?: string | null
          state?: string | null
          state_registration?: string | null
          taxpayer_type?: string | null
          temperatura_lead?: string | null
          type?: string
          ultimo_contato?: string | null
          updated_at?: string
          valor_estimado?: number | null
          website?: string | null
          whatsapp?: string | null
          whatsapp_photo_synced_at?: string | null
          zip_code?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contacts_campaign_idea_id_fkey"
            columns: ["campaign_idea_id"]
            isOneToOne: false
            referencedRelation: "digital_ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_campaign_recipient_reconciliations: {
        Row: {
          actor_app_user_id: string
          actor_auth_user_id: string
          after_status: string
          before_status: string
          campaign_id: string
          evidence_delivery_status: string
          evidence_snapshot: NonNullable<Json>
          id: string
          provider_message_id: string
          recipient_id: string
          reconciled_at: string
          service_message_id: string
        }
        ComputedFields: never
        Insert: {
          actor_app_user_id: string
          actor_auth_user_id: string
          after_status: string
          before_status: string
          campaign_id: string
          evidence_delivery_status: string
          evidence_snapshot: NonNullable<Json>
          id?: string
          provider_message_id: string
          recipient_id: string
          reconciled_at?: string
          service_message_id: string
        }
        Update: {
          actor_app_user_id?: string
          actor_auth_user_id?: string
          after_status?: string
          before_status?: string
          campaign_id?: string
          evidence_delivery_status?: string
          evidence_snapshot?: NonNullable<Json>
          id?: string
          provider_message_id?: string
          recipient_id?: string
          reconciled_at?: string
          service_message_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_campaign_recipient_reconciliations_actor_app_user_id_fkey"
            columns: ["actor_app_user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_campaign_recipient_reconciliations_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "crm_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_campaign_recipient_reconciliations_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: true
            referencedRelation: "crm_campaign_recipients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_campaign_recipient_reconciliations_service_message_id_fkey"
            columns: ["service_message_id"]
            isOneToOne: false
            referencedRelation: "service_messages"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_campaign_recipients: {
        Row: {
          campaign_id: string
          contact_id: string
          conversation_id: string | null
          created_at: string
          delivery_mode: string | null
          error_code: string | null
          error_message: string | null
          exclusion_reason: string | null
          external_message_id: string | null
          id: string
          phone_normalized: string | null
          rendered_message: string | null
          sent_at: string | null
          service_message_id: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          contact_id: string
          conversation_id?: string | null
          created_at?: string
          delivery_mode?: string | null
          error_code?: string | null
          error_message?: string | null
          exclusion_reason?: string | null
          external_message_id?: string | null
          id?: string
          phone_normalized?: string | null
          rendered_message?: string | null
          sent_at?: string | null
          service_message_id?: string | null
          status?: string
        }
        Update: {
          campaign_id?: string
          contact_id?: string
          conversation_id?: string | null
          created_at?: string
          delivery_mode?: string | null
          error_code?: string | null
          error_message?: string | null
          exclusion_reason?: string | null
          external_message_id?: string | null
          id?: string
          phone_normalized?: string | null
          rendered_message?: string | null
          sent_at?: string | null
          service_message_id?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_campaign_recipients_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "crm_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_campaign_recipients_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_campaigns: {
        Row: {
          created_at: string
          created_by: string | null
          finished_at: string | null
          id: string
          media_type: string | null
          media_url: string | null
          message_text: string
          name: string
          segment_filters: Json | null
          started_at: string | null
          status: string
          total_eligible: number
          total_excluded: number
          total_failed: number
          total_selected: number
          total_sent: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          finished_at?: string | null
          id?: string
          media_type?: string | null
          media_url?: string | null
          message_text: string
          name: string
          segment_filters?: Json | null
          started_at?: string | null
          status?: string
          total_eligible?: number
          total_excluded?: number
          total_failed?: number
          total_selected?: number
          total_sent?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          finished_at?: string | null
          id?: string
          media_type?: string | null
          media_url?: string | null
          message_text?: string
          name?: string
          segment_filters?: Json | null
          started_at?: string | null
          status?: string
          total_eligible?: number
          total_excluded?: number
          total_failed?: number
          total_selected?: number
          total_sent?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_campaigns_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      delivery_routes: {
        Row: {
          completed_at: string | null
          created_at: string
          description: string | null
          driver_name: string | null
          id: string
          name: string
          notes: string | null
          origin_address: string | null
          route_type: string
          scheduled_date: string | null
          started_at: string | null
          status: string
          updated_at: string
          vehicle: string | null
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          description?: string | null
          driver_name?: string | null
          id?: string
          name: string
          notes?: string | null
          origin_address?: string | null
          route_type?: string
          scheduled_date?: string | null
          started_at?: string | null
          status?: string
          updated_at?: string
          vehicle?: string | null
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          description?: string | null
          driver_name?: string | null
          id?: string
          name?: string
          notes?: string | null
          origin_address?: string | null
          route_type?: string
          scheduled_date?: string | null
          started_at?: string | null
          status?: string
          updated_at?: string
          vehicle?: string | null
        }
        Relationships: []
      }
      delivery_stops: {
        Row: {
          address: string
          address_number: string | null
          city: string | null
          complement: string | null
          contact_id: string | null
          created_at: string
          customer_name: string | null
          delivered_at: string | null
          delivery_notes: string | null
          failure_reason: string | null
          id: string
          latitude: number | null
          longitude: number | null
          neighborhood: string | null
          notes: string | null
          order_id: string | null
          order_index: number
          phone: string | null
          photo_url: string | null
          reference_point: string | null
          route_id: string
          signature_url: string | null
          state: string | null
          status: string
          updated_at: string
          zip_code: string | null
        }
        ComputedFields: never
        Insert: {
          address: string
          address_number?: string | null
          city?: string | null
          complement?: string | null
          contact_id?: string | null
          created_at?: string
          customer_name?: string | null
          delivered_at?: string | null
          delivery_notes?: string | null
          failure_reason?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          neighborhood?: string | null
          notes?: string | null
          order_id?: string | null
          order_index?: number
          phone?: string | null
          photo_url?: string | null
          reference_point?: string | null
          route_id: string
          signature_url?: string | null
          state?: string | null
          status?: string
          updated_at?: string
          zip_code?: string | null
        }
        Update: {
          address?: string
          address_number?: string | null
          city?: string | null
          complement?: string | null
          contact_id?: string | null
          created_at?: string
          customer_name?: string | null
          delivered_at?: string | null
          delivery_notes?: string | null
          failure_reason?: string | null
          id?: string
          latitude?: number | null
          longitude?: number | null
          neighborhood?: string | null
          notes?: string | null
          order_id?: string | null
          order_index?: number
          phone?: string | null
          photo_url?: string | null
          reference_point?: string | null
          route_id?: string
          signature_url?: string | null
          state?: string | null
          status?: string
          updated_at?: string
          zip_code?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "delivery_stops_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "delivery_routes"
            referencedColumns: ["id"]
          },
        ]
      }
      digital_idea_types: {
        Row: {
          color: string
          created_at: string
          icon: string
          id: string
          is_active: boolean
          is_default: boolean
          key: string
          label: string
          order_index: number
        }
        ComputedFields: never
        Insert: {
          color?: string
          created_at?: string
          icon?: string
          id?: string
          is_active?: boolean
          is_default?: boolean
          key: string
          label: string
          order_index?: number
        }
        Update: {
          color?: string
          created_at?: string
          icon?: string
          id?: string
          is_active?: boolean
          is_default?: boolean
          key?: string
          label?: string
          order_index?: number
        }
        Relationships: []
      }
      digital_ideas: {
        Row: {
          action_tags: Json | null
          created_at: string
          custom_field_values: Json | null
          custom_fields: Json | null
          id: string
          idea_type: string
          key_message: string | null
          kpi: string | null
          media_urls: Json | null
          node_id: string | null
          objective: string | null
          order_index: number | null
          product_id: string | null
          seasonal_date: string | null
          seasonal_day_id: string | null
          serial_number: string | null
          status: string
          target_audience: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_tags?: Json | null
          created_at?: string
          custom_field_values?: Json | null
          custom_fields?: Json | null
          id?: string
          idea_type?: string
          key_message?: string | null
          kpi?: string | null
          media_urls?: Json | null
          node_id?: string | null
          objective?: string | null
          order_index?: number | null
          product_id?: string | null
          seasonal_date?: string | null
          seasonal_day_id?: string | null
          serial_number?: string | null
          status?: string
          target_audience?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          action_tags?: Json | null
          created_at?: string
          custom_field_values?: Json | null
          custom_fields?: Json | null
          id?: string
          idea_type?: string
          key_message?: string | null
          kpi?: string | null
          media_urls?: Json | null
          node_id?: string | null
          objective?: string | null
          order_index?: number | null
          product_id?: string | null
          seasonal_date?: string | null
          seasonal_day_id?: string | null
          serial_number?: string | null
          status?: string
          target_audience?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "digital_ideas_node_id_fkey"
            columns: ["node_id"]
            isOneToOne: false
            referencedRelation: "nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "digital_ideas_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "digital_ideas_seasonal_day_id_fkey"
            columns: ["seasonal_day_id"]
            isOneToOne: false
            referencedRelation: "seasonal_days"
            referencedColumns: ["id"]
          },
        ]
      }
      digital_interactions: {
        Row: {
          actual_response: string | null
          ai_suggested_response: string | null
          contact_handle: string | null
          contact_name: string | null
          content: string
          created_at: string
          funnel_stage: string
          id: string
          interaction_type: string
          platform_id: string | null
          responded_at: string | null
          status: string
          updated_at: string
          variation_id: string | null
        }
        ComputedFields: never
        Insert: {
          actual_response?: string | null
          ai_suggested_response?: string | null
          contact_handle?: string | null
          contact_name?: string | null
          content: string
          created_at?: string
          funnel_stage?: string
          id?: string
          interaction_type?: string
          platform_id?: string | null
          responded_at?: string | null
          status?: string
          updated_at?: string
          variation_id?: string | null
        }
        Update: {
          actual_response?: string | null
          ai_suggested_response?: string | null
          contact_handle?: string | null
          contact_name?: string | null
          content?: string
          created_at?: string
          funnel_stage?: string
          id?: string
          interaction_type?: string
          platform_id?: string | null
          responded_at?: string | null
          status?: string
          updated_at?: string
          variation_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "digital_interactions_platform_id_fkey"
            columns: ["platform_id"]
            isOneToOne: false
            referencedRelation: "digital_platforms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "digital_interactions_variation_id_fkey"
            columns: ["variation_id"]
            isOneToOne: false
            referencedRelation: "digital_variations"
            referencedColumns: ["id"]
          },
        ]
      }
      digital_knowledge_base: {
        Row: {
          answer: string
          category: string
          created_at: string
          id: string
          is_active: boolean
          keywords: string[] | null
          platform_id: string | null
          question: string
          updated_at: string
          usage_count: number
        }
        ComputedFields: never
        Insert: {
          answer: string
          category?: string
          created_at?: string
          id?: string
          is_active?: boolean
          keywords?: string[] | null
          platform_id?: string | null
          question: string
          updated_at?: string
          usage_count?: number
        }
        Update: {
          answer?: string
          category?: string
          created_at?: string
          id?: string
          is_active?: boolean
          keywords?: string[] | null
          platform_id?: string | null
          question?: string
          updated_at?: string
          usage_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "digital_knowledge_base_platform_id_fkey"
            columns: ["platform_id"]
            isOneToOne: false
            referencedRelation: "digital_platforms"
            referencedColumns: ["id"]
          },
        ]
      }
      digital_media: {
        Row: {
          ai_enhanced: boolean | null
          created_at: string
          enhancement_type: string | null
          file_size: number | null
          file_type: string | null
          filename: string | null
          folder_id: string | null
          id: string
          idea_id: string | null
          is_product_cover: boolean
          original_url: string | null
          parent_media_id: string | null
          product_id: string | null
          quality_status: string | null
          tags: string[] | null
          url: string
          variation_id: string | null
          version: number | null
        }
        ComputedFields: never
        Insert: {
          ai_enhanced?: boolean | null
          created_at?: string
          enhancement_type?: string | null
          file_size?: number | null
          file_type?: string | null
          filename?: string | null
          folder_id?: string | null
          id?: string
          idea_id?: string | null
          is_product_cover?: boolean
          original_url?: string | null
          parent_media_id?: string | null
          product_id?: string | null
          quality_status?: string | null
          tags?: string[] | null
          url: string
          variation_id?: string | null
          version?: number | null
        }
        Update: {
          ai_enhanced?: boolean | null
          created_at?: string
          enhancement_type?: string | null
          file_size?: number | null
          file_type?: string | null
          filename?: string | null
          folder_id?: string | null
          id?: string
          idea_id?: string | null
          is_product_cover?: boolean
          original_url?: string | null
          parent_media_id?: string | null
          product_id?: string | null
          quality_status?: string | null
          tags?: string[] | null
          url?: string
          variation_id?: string | null
          version?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "digital_media_folder_id_fkey"
            columns: ["folder_id"]
            isOneToOne: false
            referencedRelation: "digital_media_folders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "digital_media_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "digital_ideas"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "digital_media_parent_media_id_fkey"
            columns: ["parent_media_id"]
            isOneToOne: false
            referencedRelation: "digital_media"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "digital_media_variation_id_fkey"
            columns: ["variation_id"]
            isOneToOne: false
            referencedRelation: "digital_variations"
            referencedColumns: ["id"]
          },
        ]
      }
      digital_media_folders: {
        Row: {
          color: string | null
          created_at: string
          id: string
          name: string
          order_index: number | null
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          created_at?: string
          id?: string
          name: string
          order_index?: number | null
        }
        Update: {
          color?: string | null
          created_at?: string
          id?: string
          name?: string
          order_index?: number | null
        }
        Relationships: []
      }
      digital_platform_groups: {
        Row: {
          created_at: string
          icon: string
          id: string
          is_active: boolean
          name: string
          order_index: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          icon?: string
          id?: string
          is_active?: boolean
          name: string
          order_index?: number
        }
        Update: {
          created_at?: string
          icon?: string
          id?: string
          is_active?: boolean
          name?: string
          order_index?: number
        }
        Relationships: []
      }
      digital_platforms: {
        Row: {
          aspect_ratio: string | null
          checklist_template: Json | null
          created_at: string
          custom_fields: Json | null
          duration: string | null
          fields: string[] | null
          group_id: string | null
          group_type: string
          icon: string
          id: string
          is_active: boolean
          name: string
          order_index: number
          parent_id: string | null
          platform_replica: NonNullable<Json>
          structure_media_urls: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          aspect_ratio?: string | null
          checklist_template?: Json | null
          created_at?: string
          custom_fields?: Json | null
          duration?: string | null
          fields?: string[] | null
          group_id?: string | null
          group_type?: string
          icon?: string
          id?: string
          is_active?: boolean
          name: string
          order_index?: number
          parent_id?: string | null
          platform_replica?: NonNullable<Json>
          structure_media_urls?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          aspect_ratio?: string | null
          checklist_template?: Json | null
          created_at?: string
          custom_fields?: Json | null
          duration?: string | null
          fields?: string[] | null
          group_id?: string | null
          group_type?: string
          icon?: string
          id?: string
          is_active?: boolean
          name?: string
          order_index?: number
          parent_id?: string | null
          platform_replica?: NonNullable<Json>
          structure_media_urls?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "digital_platforms_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "digital_platform_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "digital_platforms_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "digital_platforms"
            referencedColumns: ["id"]
          },
        ]
      }
      digital_templates: {
        Row: {
          checklist_template: Json | null
          config: Json | null
          created_at: string
          id: string
          name: string
          platform: string
        }
        ComputedFields: never
        Insert: {
          checklist_template?: Json | null
          config?: Json | null
          created_at?: string
          id?: string
          name: string
          platform: string
        }
        Update: {
          checklist_template?: Json | null
          config?: Json | null
          created_at?: string
          id?: string
          name?: string
          platform?: string
        }
        Relationships: []
      }
      digital_trends: {
        Row: {
          created_at: string
          id: string
          insights: string | null
          niche: string | null
          query: string
          results: Json | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          insights?: string | null
          niche?: string | null
          query: string
          results?: Json | null
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          insights?: string | null
          niche?: string | null
          query?: string
          results?: Json | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      digital_variations: {
        Row: {
          additional_dates: Json | null
          aspect_ratio: string | null
          caption: string | null
          chapters: string | null
          checklist: Json | null
          cover_url: string | null
          created_at: string
          cta: string | null
          custom_field_values: Json | null
          description: string | null
          duration_seconds: number | null
          extra_media_ids: Json | null
          hashtags: string | null
          hidden_inherited_media: Json | null
          id: string
          idea_id: string
          is_posted: boolean
          is_template: boolean | null
          link: string | null
          media_mode: string | null
          media_transforms: Json | null
          media_urls: Json | null
          metric_clicks: number | null
          metric_ctr: number | null
          metric_engagement: number | null
          metric_reach: number | null
          metric_retention: number | null
          music: string | null
          order_index: number | null
          platform: string
          playlist: string | null
          resolution: string | null
          scheduled_date: string | null
          scheduled_time: string | null
          status: string
          tags: string | null
          template_name: string | null
          thumbnail_url: string | null
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          additional_dates?: Json | null
          aspect_ratio?: string | null
          caption?: string | null
          chapters?: string | null
          checklist?: Json | null
          cover_url?: string | null
          created_at?: string
          cta?: string | null
          custom_field_values?: Json | null
          description?: string | null
          duration_seconds?: number | null
          extra_media_ids?: Json | null
          hashtags?: string | null
          hidden_inherited_media?: Json | null
          id?: string
          idea_id: string
          is_posted?: boolean
          is_template?: boolean | null
          link?: string | null
          media_mode?: string | null
          media_transforms?: Json | null
          media_urls?: Json | null
          metric_clicks?: number | null
          metric_ctr?: number | null
          metric_engagement?: number | null
          metric_reach?: number | null
          metric_retention?: number | null
          music?: string | null
          order_index?: number | null
          platform: string
          playlist?: string | null
          resolution?: string | null
          scheduled_date?: string | null
          scheduled_time?: string | null
          status?: string
          tags?: string | null
          template_name?: string | null
          thumbnail_url?: string | null
          title?: string | null
          updated_at?: string
        }
        Update: {
          additional_dates?: Json | null
          aspect_ratio?: string | null
          caption?: string | null
          chapters?: string | null
          checklist?: Json | null
          cover_url?: string | null
          created_at?: string
          cta?: string | null
          custom_field_values?: Json | null
          description?: string | null
          duration_seconds?: number | null
          extra_media_ids?: Json | null
          hashtags?: string | null
          hidden_inherited_media?: Json | null
          id?: string
          idea_id?: string
          is_posted?: boolean
          is_template?: boolean | null
          link?: string | null
          media_mode?: string | null
          media_transforms?: Json | null
          media_urls?: Json | null
          metric_clicks?: number | null
          metric_ctr?: number | null
          metric_engagement?: number | null
          metric_reach?: number | null
          metric_retention?: number | null
          music?: string | null
          order_index?: number | null
          platform?: string
          playlist?: string | null
          resolution?: string | null
          scheduled_date?: string | null
          scheduled_time?: string | null
          status?: string
          tags?: string | null
          template_name?: string | null
          thumbnail_url?: string | null
          title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "digital_variations_idea_id_fkey"
            columns: ["idea_id"]
            isOneToOne: false
            referencedRelation: "digital_ideas"
            referencedColumns: ["id"]
          },
        ]
      }
      economic_cost_configuration_components: {
        Row: {
          component_product_id: string
          component_variant_id: string | null
          configuration_id: string
          created_at: string
          id: string
          incidence: string
          notes: string | null
          quantity: number
          sort_order: number
          subcategory: string | null
        }
        ComputedFields: never
        Insert: {
          component_product_id: string
          component_variant_id?: string | null
          configuration_id: string
          created_at?: string
          id?: string
          incidence: string
          notes?: string | null
          quantity: number
          sort_order?: number
          subcategory?: string | null
        }
        Update: {
          component_product_id?: string
          component_variant_id?: string | null
          configuration_id?: string
          created_at?: string
          id?: string
          incidence?: string
          notes?: string | null
          quantity?: number
          sort_order?: number
          subcategory?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "economic_cost_configuration_component_component_product_id_fkey"
            columns: ["component_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_cost_configuration_component_component_variant_id_fkey"
            columns: ["component_variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_cost_configuration_components_configuration_id_fkey"
            columns: ["configuration_id"]
            isOneToOne: false
            referencedRelation: "economic_cost_configurations"
            referencedColumns: ["id"]
          },
        ]
      }
      economic_cost_configurations: {
        Row: {
          block: string
          code: string
          commercial_presentation_id: string | null
          created_at: string
          id: string
          is_active: boolean
          is_zero_confirmed: boolean
          name: string
          notes: string | null
          product_id: string
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          block: string
          code: string
          commercial_presentation_id?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          is_zero_confirmed?: boolean
          name: string
          notes?: string | null
          product_id: string
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          block?: string
          code?: string
          commercial_presentation_id?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          is_zero_confirmed?: boolean
          name?: string
          notes?: string | null
          product_id?: string
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "economic_cost_configurations_commercial_presentation_id_fkey"
            columns: ["commercial_presentation_id"]
            isOneToOne: false
            referencedRelation: "commercial_presentations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_cost_configurations_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_cost_configurations_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      economic_financial_attributions: {
        Row: {
          allocated_value: number
          block: string
          created_at: string
          created_by: string | null
          effect: string
          financial_entry_id: string
          id: string
          incident_id: string | null
          notes: string | null
          order_id: string | null
          subcategory: string
        }
        ComputedFields: never
        Insert: {
          allocated_value: number
          block: string
          created_at?: string
          created_by?: string | null
          effect?: string
          financial_entry_id: string
          id?: string
          incident_id?: string | null
          notes?: string | null
          order_id?: string | null
          subcategory: string
        }
        Update: {
          allocated_value?: number
          block?: string
          created_at?: string
          created_by?: string | null
          effect?: string
          financial_entry_id?: string
          id?: string
          incident_id?: string | null
          notes?: string | null
          order_id?: string | null
          subcategory?: string
        }
        Relationships: [
          {
            foreignKeyName: "economic_financial_attributions_financial_entry_id_fkey"
            columns: ["financial_entry_id"]
            isOneToOne: false
            referencedRelation: "financial_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_financial_attributions_incident_id_fkey"
            columns: ["incident_id"]
            isOneToOne: false
            referencedRelation: "operational_incidents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_financial_attributions_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      economic_prediction_reconciliations: {
        Row: {
          comparison_snapshot: NonNullable<Json>
          created_at: string
          created_by: string | null
          financial_entry_id: string | null
          financial_snapshot: NonNullable<Json>
          id: string
          marketplace_settlement_id: string | null
          notes: string | null
          observed_snapshot: NonNullable<Json>
          order_id: string | null
          pending_snapshot: NonNullable<Json>
          prediction_snapshot_id: string
          reconciliation_version: number
          status: string
        }
        ComputedFields: never
        Insert: {
          comparison_snapshot?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          financial_entry_id?: string | null
          financial_snapshot?: NonNullable<Json>
          id?: string
          marketplace_settlement_id?: string | null
          notes?: string | null
          observed_snapshot?: NonNullable<Json>
          order_id?: string | null
          pending_snapshot?: NonNullable<Json>
          prediction_snapshot_id: string
          reconciliation_version: number
          status: string
        }
        Update: {
          comparison_snapshot?: NonNullable<Json>
          created_at?: string
          created_by?: string | null
          financial_entry_id?: string | null
          financial_snapshot?: NonNullable<Json>
          id?: string
          marketplace_settlement_id?: string | null
          notes?: string | null
          observed_snapshot?: NonNullable<Json>
          order_id?: string | null
          pending_snapshot?: NonNullable<Json>
          prediction_snapshot_id?: string
          reconciliation_version?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "economic_prediction_reconciliati_marketplace_settlement_id_fkey"
            columns: ["marketplace_settlement_id"]
            isOneToOne: false
            referencedRelation: "marketplace_settlements"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_prediction_reconciliations_financial_entry_id_fkey"
            columns: ["financial_entry_id"]
            isOneToOne: false
            referencedRelation: "financial_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_prediction_reconciliations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_prediction_reconciliations_prediction_snapshot_id_fkey"
            columns: ["prediction_snapshot_id"]
            isOneToOne: false
            referencedRelation: "economic_prediction_snapshots"
            referencedColumns: ["id"]
          },
        ]
      }
      economic_prediction_snapshots: {
        Row: {
          channel_account_id: string | null
          commercial_presentation_id: string | null
          confidence: string
          created_at: string
          created_by: string | null
          decision_note: string | null
          effective_at: string
          engine_key: string
          engine_version: string
          evidence_snapshot: NonNullable<Json>
          id: string
          input_snapshot: NonNullable<Json>
          marketplace: string
          marketplace_product_mapping_id: string | null
          pending_snapshot: NonNullable<Json>
          product_id: string | null
          result_snapshot: NonNullable<Json>
          rule_version: string | null
          rule_version_id: string | null
          snapshot_key: string
          snapshot_schema_version: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          channel_account_id?: string | null
          commercial_presentation_id?: string | null
          confidence: string
          created_at?: string
          created_by?: string | null
          decision_note?: string | null
          effective_at: string
          engine_key: string
          engine_version: string
          evidence_snapshot?: NonNullable<Json>
          id?: string
          input_snapshot: NonNullable<Json>
          marketplace: string
          marketplace_product_mapping_id?: string | null
          pending_snapshot?: NonNullable<Json>
          product_id?: string | null
          result_snapshot: NonNullable<Json>
          rule_version?: string | null
          rule_version_id?: string | null
          snapshot_key?: string
          snapshot_schema_version?: string
          variant_id?: string | null
        }
        Update: {
          channel_account_id?: string | null
          commercial_presentation_id?: string | null
          confidence?: string
          created_at?: string
          created_by?: string | null
          decision_note?: string | null
          effective_at?: string
          engine_key?: string
          engine_version?: string
          evidence_snapshot?: NonNullable<Json>
          id?: string
          input_snapshot?: NonNullable<Json>
          marketplace?: string
          marketplace_product_mapping_id?: string | null
          pending_snapshot?: NonNullable<Json>
          product_id?: string | null
          result_snapshot?: NonNullable<Json>
          rule_version?: string | null
          rule_version_id?: string | null
          snapshot_key?: string
          snapshot_schema_version?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "economic_prediction_snapshots_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_prediction_snapshots_commercial_presentation_id_fkey"
            columns: ["commercial_presentation_id"]
            isOneToOne: false
            referencedRelation: "commercial_presentations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_prediction_snapshots_marketplace_product_mapping__fkey"
            columns: ["marketplace_product_mapping_id"]
            isOneToOne: false
            referencedRelation: "marketplace_product_mappings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_prediction_snapshots_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_prediction_snapshots_rule_version_id_fkey"
            columns: ["rule_version_id"]
            isOneToOne: false
            referencedRelation: "economic_rule_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_prediction_snapshots_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      economic_rule_evidence: {
        Row: {
          created_at: string
          evidence_type: string
          id: string
          is_offer_specific: boolean
          marketplace_product_mapping_id: string | null
          observed_from: string | null
          observed_to: string | null
          payload: NonNullable<Json>
          rule_version_id: string
          source_ref: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          evidence_type: string
          id?: string
          is_offer_specific?: boolean
          marketplace_product_mapping_id?: string | null
          observed_from?: string | null
          observed_to?: string | null
          payload?: NonNullable<Json>
          rule_version_id: string
          source_ref: string
        }
        Update: {
          created_at?: string
          evidence_type?: string
          id?: string
          is_offer_specific?: boolean
          marketplace_product_mapping_id?: string | null
          observed_from?: string | null
          observed_to?: string | null
          payload?: NonNullable<Json>
          rule_version_id?: string
          source_ref?: string
        }
        Relationships: [
          {
            foreignKeyName: "economic_rule_evidence_marketplace_product_mapping_id_fkey"
            columns: ["marketplace_product_mapping_id"]
            isOneToOne: false
            referencedRelation: "marketplace_product_mappings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_rule_evidence_rule_version_id_fkey"
            columns: ["rule_version_id"]
            isOneToOne: false
            referencedRelation: "economic_rule_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      economic_rule_versions: {
        Row: {
          channel_account_id: string | null
          created_at: string
          effective_from: string
          effective_to: string | null
          engine_key: string
          engine_version: string
          id: string
          marketplace: string
          marketplace_product_mapping_id: string | null
          parameters: NonNullable<Json>
          rule_key: string
          rule_version: string
          source_summary: string | null
          status: string
          supersedes_rule_version_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel_account_id?: string | null
          created_at?: string
          effective_from: string
          effective_to?: string | null
          engine_key: string
          engine_version: string
          id?: string
          marketplace: string
          marketplace_product_mapping_id?: string | null
          parameters?: NonNullable<Json>
          rule_key: string
          rule_version: string
          source_summary?: string | null
          status?: string
          supersedes_rule_version_id?: string | null
          updated_at?: string
        }
        Update: {
          channel_account_id?: string | null
          created_at?: string
          effective_from?: string
          effective_to?: string | null
          engine_key?: string
          engine_version?: string
          id?: string
          marketplace?: string
          marketplace_product_mapping_id?: string | null
          parameters?: NonNullable<Json>
          rule_key?: string
          rule_version?: string
          source_summary?: string | null
          status?: string
          supersedes_rule_version_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "economic_rule_versions_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_rule_versions_marketplace_product_mapping_id_fkey"
            columns: ["marketplace_product_mapping_id"]
            isOneToOne: false
            referencedRelation: "marketplace_product_mappings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "economic_rule_versions_supersedes_rule_version_id_fkey"
            columns: ["supersedes_rule_version_id"]
            isOneToOne: false
            referencedRelation: "economic_rule_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_bank_account_observations: {
        Row: {
          account_id: string
          cutoff_kind: string
          id: string
          observed_balance: number
          observed_on: string
          recorded_at: string
          recorded_by: string
          source: string
        }
        ComputedFields: never
        Insert: {
          account_id: string
          cutoff_kind: string
          id?: string
          observed_balance: number
          observed_on: string
          recorded_at?: string
          recorded_by: string
          source: string
        }
        Update: {
          account_id?: string
          cutoff_kind?: string
          id?: string
          observed_balance?: number
          observed_on?: string
          recorded_at?: string
          recorded_by?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_bank_account_observations_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_bank_statement_evidence_groups: {
        Row: {
          account_id: string
          bank_rows: NonNullable<Json>
          created_at: string
          created_by: string
          file_name: string
          file_type: string
          id: string
          movement_date: string
          movement_snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          account_id: string
          bank_rows: NonNullable<Json>
          created_at?: string
          created_by: string
          file_name: string
          file_type: string
          id?: string
          movement_date: string
          movement_snapshot: NonNullable<Json>
        }
        Update: {
          account_id?: string
          bank_rows?: NonNullable<Json>
          created_at?: string
          created_by?: string
          file_name?: string
          file_type?: string
          id?: string
          movement_date?: string
          movement_snapshot?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "fin_bank_statement_evidence_groups_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_bank_statement_evidence_movements: {
        Row: {
          group_id: string
          movement_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          movement_id: string
        }
        Update: {
          group_id?: string
          movement_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_bank_statement_evidence_movements_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "fin_bank_statement_evidence_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_bank_statement_evidence_rows: {
        Row: {
          group_id: string
          hash: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          hash: string
        }
        Update: {
          group_id?: string
          hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_bank_statement_evidence_rows_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "fin_bank_statement_evidence_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_credit_card_observations: {
        Row: {
          account_id: string
          available_limit: number | null
          closing_date: string | null
          due_date: string | null
          id: string
          invoice_state: string
          observed_invoice_amount: number | null
          observed_on: string
          recorded_at: string
          recorded_by: string
          source: string
          total_limit: number | null
        }
        ComputedFields: never
        Insert: {
          account_id: string
          available_limit?: number | null
          closing_date?: string | null
          due_date?: string | null
          id?: string
          invoice_state?: string
          observed_invoice_amount?: number | null
          observed_on: string
          recorded_at?: string
          recorded_by: string
          source: string
          total_limit?: number | null
        }
        Update: {
          account_id?: string
          available_limit?: number | null
          closing_date?: string | null
          due_date?: string | null
          id?: string
          invoice_state?: string
          observed_invoice_amount?: number | null
          observed_on?: string
          recorded_at?: string
          recorded_by?: string
          source?: string
          total_limit?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "fin_credit_card_observations_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      fin_mc_manual_receipts: {
        Row: {
          actor_id: string
          context_id: string
          created_at: string
          entry_id: string
          payload: NonNullable<Json>
          request_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          context_id: string
          created_at?: string
          entry_id: string
          payload: NonNullable<Json>
          request_id: string
        }
        Update: {
          actor_id?: string
          context_id?: string
          created_at?: string
          entry_id?: string
          payload?: NonNullable<Json>
          request_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_mc_manual_receipts_context_id_entry_id_fkey"
            columns: ["context_id", "entry_id"]
            isOneToOne: false
            referencedRelation: "financial_entries"
            referencedColumns: ["context_id", "id"]
          },
          {
            foreignKeyName: "fin_mc_manual_receipts_context_id_fkey"
            columns: ["context_id"]
            isOneToOne: false
            referencedRelation: "financial_contexts"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_accounts: {
        Row: {
          account_number: string | null
          agency: string | null
          balance_opening_date: string | null
          bank_name: string | null
          context_id: string
          created_at: string
          current_balance: number
          id: string
          initial_balance: number
          is_active: boolean
          name: string
          type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          account_number?: string | null
          agency?: string | null
          balance_opening_date?: string | null
          bank_name?: string | null
          context_id: string
          created_at?: string
          current_balance?: number
          id?: string
          initial_balance?: number
          is_active?: boolean
          name: string
          type: string
          updated_at?: string
        }
        Update: {
          account_number?: string | null
          agency?: string | null
          balance_opening_date?: string | null
          bank_name?: string | null
          context_id?: string
          created_at?: string
          current_balance?: number
          id?: string
          initial_balance?: number
          is_active?: boolean
          name?: string
          type?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_mc_context_fk"
            columns: ["context_id"]
            isOneToOne: false
            referencedRelation: "financial_contexts"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_categories: {
        Row: {
          color: string | null
          context_id: string
          created_at: string
          id: string
          is_active: boolean
          name: string
          type: string
        }
        ComputedFields: never
        Insert: {
          color?: string | null
          context_id: string
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          type: string
        }
        Update: {
          color?: string | null
          context_id?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "fin_mc_context_fk"
            columns: ["context_id"]
            isOneToOne: false
            referencedRelation: "financial_contexts"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_context_members: {
        Row: {
          access_level: string
          active: boolean
          auth_user_id: string
          context_id: string
        }
        ComputedFields: never
        Insert: {
          access_level: string
          active?: boolean
          auth_user_id: string
          context_id: string
        }
        Update: {
          access_level?: string
          active?: boolean
          auth_user_id?: string
          context_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "financial_context_members_context_id_fkey"
            columns: ["context_id"]
            isOneToOne: false
            referencedRelation: "financial_contexts"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_contexts: {
        Row: {
          active: boolean
          id: string
          model: string
          name: string
          policy: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          id: string
          model: string
          name: string
          policy: string
        }
        Update: {
          active?: boolean
          id?: string
          model?: string
          name?: string
          policy?: string
        }
        Relationships: []
      }
      financial_entries: {
        Row: {
          account_id: string | null
          cancelled_at: string | null
          cancelled_reason: string | null
          category_id: string | null
          channel_account_id: string | null
          competence_date: string | null
          conciliated_at: string | null
          contact_id: string | null
          context_id: string
          created_at: string
          description: string
          document_number: string | null
          due_date: string
          external_freight_purchase_order_id: string | null
          id: string
          import_external_id: string | null
          import_file_name: string | null
          import_file_type: string | null
          import_hash: string | null
          import_source: string | null
          import_transaction_date: string | null
          imported_at: string | null
          imported_by: string | null
          is_conciliated: boolean
          issue_date: string | null
          lifecycle_status: string
          marketplace_account: string | null
          notes: string | null
          order_id: string | null
          original_due_date: string | null
          parent_entry_id: string | null
          payment_date: string | null
          payment_method: string | null
          platform_id: string | null
          purchase_installment_number: number | null
          purchase_order_id: string | null
          recurrence_day: number | null
          recurrence_end_date: string | null
          recurrence_sequence: number | null
          recurrence_series_id: string | null
          recurrence_type: string | null
          recurrence_use_business_days: boolean | null
          sales_channel: string | null
          type: string
          updated_at: string
          value: number
          value_historical_settlement: number
          value_paid: number
          value_supplier_credit: number
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          cancelled_at?: string | null
          cancelled_reason?: string | null
          category_id?: string | null
          channel_account_id?: string | null
          competence_date?: string | null
          conciliated_at?: string | null
          contact_id?: string | null
          context_id: string
          created_at?: string
          description: string
          document_number?: string | null
          due_date: string
          external_freight_purchase_order_id?: string | null
          id?: string
          import_external_id?: string | null
          import_file_name?: string | null
          import_file_type?: string | null
          import_hash?: string | null
          import_source?: string | null
          import_transaction_date?: string | null
          imported_at?: string | null
          imported_by?: string | null
          is_conciliated?: boolean
          issue_date?: string | null
          lifecycle_status?: string
          marketplace_account?: string | null
          notes?: string | null
          order_id?: string | null
          original_due_date?: string | null
          parent_entry_id?: string | null
          payment_date?: string | null
          payment_method?: string | null
          platform_id?: string | null
          purchase_installment_number?: number | null
          purchase_order_id?: string | null
          recurrence_day?: number | null
          recurrence_end_date?: string | null
          recurrence_sequence?: number | null
          recurrence_series_id?: string | null
          recurrence_type?: string | null
          recurrence_use_business_days?: boolean | null
          sales_channel?: string | null
          type: string
          updated_at?: string
          value: number
          value_historical_settlement?: number
          value_paid?: number
          value_supplier_credit?: number
        }
        Update: {
          account_id?: string | null
          cancelled_at?: string | null
          cancelled_reason?: string | null
          category_id?: string | null
          channel_account_id?: string | null
          competence_date?: string | null
          conciliated_at?: string | null
          contact_id?: string | null
          context_id?: string
          created_at?: string
          description?: string
          document_number?: string | null
          due_date?: string
          external_freight_purchase_order_id?: string | null
          id?: string
          import_external_id?: string | null
          import_file_name?: string | null
          import_file_type?: string | null
          import_hash?: string | null
          import_source?: string | null
          import_transaction_date?: string | null
          imported_at?: string | null
          imported_by?: string | null
          is_conciliated?: boolean
          issue_date?: string | null
          lifecycle_status?: string
          marketplace_account?: string | null
          notes?: string | null
          order_id?: string | null
          original_due_date?: string | null
          parent_entry_id?: string | null
          payment_date?: string | null
          payment_method?: string | null
          platform_id?: string | null
          purchase_installment_number?: number | null
          purchase_order_id?: string | null
          recurrence_day?: number | null
          recurrence_end_date?: string | null
          recurrence_sequence?: number | null
          recurrence_series_id?: string | null
          recurrence_type?: string | null
          recurrence_use_business_days?: boolean | null
          sales_channel?: string | null
          type?: string
          updated_at?: string
          value?: number
          value_historical_settlement?: number
          value_paid?: number
          value_supplier_credit?: number
        }
        Relationships: [
          {
            foreignKeyName: "fin_mc_context_fk"
            columns: ["context_id"]
            isOneToOne: false
            referencedRelation: "financial_contexts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fin_mc_entry_account_fk"
            columns: ["context_id", "account_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["context_id", "id"]
          },
          {
            foreignKeyName: "fin_mc_entry_category_fk"
            columns: ["context_id", "category_id"]
            isOneToOne: false
            referencedRelation: "financial_categories"
            referencedColumns: ["context_id", "id"]
          },
          {
            foreignKeyName: "fin_mc_entry_parent_fk"
            columns: ["context_id", "parent_entry_id"]
            isOneToOne: false
            referencedRelation: "financial_entries"
            referencedColumns: ["context_id", "id"]
          },
          {
            foreignKeyName: "financial_entries_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "financial_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_external_freight_purchase_order_id_fkey"
            columns: ["external_freight_purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_parent_entry_id_fkey"
            columns: ["parent_entry_id"]
            isOneToOne: false
            referencedRelation: "financial_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_platform_id_fkey"
            columns: ["platform_id"]
            isOneToOne: false
            referencedRelation: "digital_platforms"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_entries_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_movements: {
        Row: {
          account_id: string | null
          context_id: string
          created_at: string
          created_by: string | null
          entry_id: string
          id: string
          import_external_id: string | null
          import_file_name: string | null
          import_file_type: string | null
          import_hash: string | null
          import_source: string | null
          imported_at: string | null
          imported_by: string | null
          movement_date: string
          notes: string | null
          value: number
        }
        ComputedFields: never
        Insert: {
          account_id?: string | null
          context_id: string
          created_at?: string
          created_by?: string | null
          entry_id: string
          id?: string
          import_external_id?: string | null
          import_file_name?: string | null
          import_file_type?: string | null
          import_hash?: string | null
          import_source?: string | null
          imported_at?: string | null
          imported_by?: string | null
          movement_date?: string
          notes?: string | null
          value: number
        }
        Update: {
          account_id?: string | null
          context_id?: string
          created_at?: string
          created_by?: string | null
          entry_id?: string
          id?: string
          import_external_id?: string | null
          import_file_name?: string | null
          import_file_type?: string | null
          import_hash?: string | null
          import_source?: string | null
          imported_at?: string | null
          imported_by?: string | null
          movement_date?: string
          notes?: string | null
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "fin_mc_context_fk"
            columns: ["context_id"]
            isOneToOne: false
            referencedRelation: "financial_contexts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fin_mc_movement_account_fk"
            columns: ["context_id", "account_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["context_id", "id"]
          },
          {
            foreignKeyName: "fin_mc_movement_entry_fk"
            columns: ["context_id", "entry_id"]
            isOneToOne: false
            referencedRelation: "financial_entries"
            referencedColumns: ["context_id", "id"]
          },
          {
            foreignKeyName: "financial_movements_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_movements_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "financial_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_order_links: {
        Row: {
          allocated_value: number
          created_at: string
          financial_entry_id: string
          id: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          allocated_value: number
          created_at?: string
          financial_entry_id: string
          id?: string
          order_id: string
        }
        Update: {
          allocated_value?: number
          created_at?: string
          financial_entry_id?: string
          id?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "financial_order_links_financial_entry_id_fkey"
            columns: ["financial_entry_id"]
            isOneToOne: false
            referencedRelation: "financial_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "financial_order_links_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      financial_salary_terms: {
        Row: {
          contact_id: string
          effective_from: string | null
          mode: string
          monthly_amount: number | null
          recorded_at: string
          recorded_by: string | null
          revision: number
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          effective_from?: string | null
          mode: string
          monthly_amount?: number | null
          recorded_at?: string
          recorded_by?: string | null
          revision: number
        }
        Update: {
          contact_id?: string
          effective_from?: string | null
          mode?: string
          monthly_amount?: number | null
          recorded_at?: string
          recorded_by?: string | null
          revision?: number
        }
        Relationships: [
          {
            foreignKeyName: "financial_salary_terms_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      glucodry_sealed_events: {
        Row: {
          created_at: string
          created_by: string | null
          event_key: string
          id: string
          movement_type: string
          new_balance: number
          notes: string | null
          previous_balance: number
          reference_id: string | null
          reference_type: string
          sacks: number
          storage_location_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          event_key: string
          id?: string
          movement_type: string
          new_balance: number
          notes?: string | null
          previous_balance: number
          reference_id?: string | null
          reference_type: string
          sacks: number
          storage_location_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          event_key?: string
          id?: string
          movement_type?: string
          new_balance?: number
          notes?: string | null
          previous_balance?: number
          reference_id?: string | null
          reference_type?: string
          sacks?: number
          storage_location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "glucodry_sealed_events_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: false
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      glucodry_sealed_stock: {
        Row: {
          sacks: number
          storage_location_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          sacks?: number
          storage_location_id: string
          updated_at?: string
        }
        Update: {
          sacks?: number
          storage_location_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "glucodry_sealed_stock_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: true
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      health_activity_events: {
        Row: {
          activity_segment_id: string | null
          activity_session_id: string
          athlete_id: string
          client_event_id: string
          created_by_auth_user_id: string | null
          event_type: string
          id: string
          occurred_at: string
          payload: Json | null
          recorded_at: string
          source: string
        }
        ComputedFields: never
        Insert: {
          activity_segment_id?: string | null
          activity_session_id: string
          athlete_id: string
          client_event_id: string
          created_by_auth_user_id?: string | null
          event_type: string
          id?: string
          occurred_at?: string
          payload?: Json | null
          recorded_at?: string
          source?: string
        }
        Update: {
          activity_segment_id?: string | null
          activity_session_id?: string
          athlete_id?: string
          client_event_id?: string
          created_by_auth_user_id?: string | null
          event_type?: string
          id?: string
          occurred_at?: string
          payload?: Json | null
          recorded_at?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_activity_events_activity_segment_id_fkey"
            columns: ["activity_segment_id"]
            isOneToOne: false
            referencedRelation: "health_activity_segments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_activity_events_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_activity_events_session_athlete_fkey"
            columns: ["activity_session_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_activity_sessions"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_activity_modalities: {
        Row: {
          code: string
          created_at: string
          is_active: boolean
          metric_profile: string
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          is_active?: boolean
          metric_profile: string
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          is_active?: boolean
          metric_profile?: string
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      health_activity_segments: {
        Row: {
          activity_session_id: string
          athlete_id: string
          avg_hr_bpm: number | null
          cadence_spm: number | null
          client_event_id: string
          created_at: string
          distance_meters: number | null
          duration_seconds: number | null
          id: string
          label: string | null
          notes: string | null
          pace_seconds_per_km: number | null
          segment_type: string
          sequence_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activity_session_id: string
          athlete_id: string
          avg_hr_bpm?: number | null
          cadence_spm?: number | null
          client_event_id: string
          created_at?: string
          distance_meters?: number | null
          duration_seconds?: number | null
          id?: string
          label?: string | null
          notes?: string | null
          pace_seconds_per_km?: number | null
          segment_type?: string
          sequence_order: number
          updated_at?: string
        }
        Update: {
          activity_session_id?: string
          athlete_id?: string
          avg_hr_bpm?: number | null
          cadence_spm?: number | null
          client_event_id?: string
          created_at?: string
          distance_meters?: number | null
          duration_seconds?: number | null
          id?: string
          label?: string | null
          notes?: string | null
          pace_seconds_per_km?: number | null
          segment_type?: string
          sequence_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_activity_segments_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_activity_segments_session_athlete_fkey"
            columns: ["activity_session_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_activity_sessions"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_activity_sessions: {
        Row: {
          active_duration_seconds: number | null
          athlete_id: string
          avg_hr_bpm: number | null
          avg_pace_seconds_per_km: number | null
          avg_speed_kmh: number | null
          cadence_spm: number | null
          calories_kcal: number | null
          client_event_id: string
          created_at: string
          created_by_auth_user_id: string
          distance_meters: number | null
          elevation_gain_m: number | null
          ended_at: string | null
          id: string
          max_hr_bpm: number | null
          modality_code: string
          notes: string | null
          pause_accumulated_seconds: number
          paused_at: string | null
          record_status: string
          rpe: number | null
          source: string
          started_at: string
          status: string
          steps: number | null
          title: string
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          voided_by_auth_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          active_duration_seconds?: number | null
          athlete_id: string
          avg_hr_bpm?: number | null
          avg_pace_seconds_per_km?: number | null
          avg_speed_kmh?: number | null
          cadence_spm?: number | null
          calories_kcal?: number | null
          client_event_id: string
          created_at?: string
          created_by_auth_user_id?: string
          distance_meters?: number | null
          elevation_gain_m?: number | null
          ended_at?: string | null
          id?: string
          max_hr_bpm?: number | null
          modality_code: string
          notes?: string | null
          pause_accumulated_seconds?: number
          paused_at?: string | null
          record_status?: string
          rpe?: number | null
          source?: string
          started_at?: string
          status?: string
          steps?: number | null
          title: string
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by_auth_user_id?: string | null
        }
        Update: {
          active_duration_seconds?: number | null
          athlete_id?: string
          avg_hr_bpm?: number | null
          avg_pace_seconds_per_km?: number | null
          avg_speed_kmh?: number | null
          cadence_spm?: number | null
          calories_kcal?: number | null
          client_event_id?: string
          created_at?: string
          created_by_auth_user_id?: string
          distance_meters?: number | null
          elevation_gain_m?: number | null
          ended_at?: string | null
          id?: string
          max_hr_bpm?: number | null
          modality_code?: string
          notes?: string | null
          pause_accumulated_seconds?: number
          paused_at?: string | null
          record_status?: string
          rpe?: number | null
          source?: string
          started_at?: string
          status?: string
          steps?: number | null
          title?: string
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by_auth_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_activity_sessions_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_activity_sessions_modality_code_fkey"
            columns: ["modality_code"]
            isOneToOne: false
            referencedRelation: "health_activity_modalities"
            referencedColumns: ["code"]
          },
        ]
      }
      health_athlete_access: {
        Row: {
          access_role: string
          athlete_id: string
          can_manage_access: boolean
          can_read: boolean
          can_write: boolean
          created_at: string
          granted_at: string
          granted_by_auth_user_id: string
          id: string
          principal_auth_user_id: string
          revoked_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_role: string
          athlete_id: string
          can_manage_access?: boolean
          can_read?: boolean
          can_write?: boolean
          created_at?: string
          granted_at?: string
          granted_by_auth_user_id?: string
          id?: string
          principal_auth_user_id: string
          revoked_at?: string | null
          updated_at?: string
        }
        Update: {
          access_role?: string
          athlete_id?: string
          can_manage_access?: boolean
          can_read?: boolean
          can_write?: boolean
          created_at?: string
          granted_at?: string
          granted_by_auth_user_id?: string
          id?: string
          principal_auth_user_id?: string
          revoked_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_athlete_access_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_athlete_preferences: {
        Row: {
          athlete_id: string
          created_at: string
          default_location_id: string | null
          notes: string | null
          preferred_session_minutes: number | null
          preferred_sessions_per_week: number | null
          training_time_preference: string | null
          unit_system: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          created_at?: string
          default_location_id?: string | null
          notes?: string | null
          preferred_session_minutes?: number | null
          preferred_sessions_per_week?: number | null
          training_time_preference?: string | null
          unit_system?: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          created_at?: string
          default_location_id?: string | null
          notes?: string | null
          preferred_session_minutes?: number | null
          preferred_sessions_per_week?: number | null
          training_time_preference?: string | null
          unit_system?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_athlete_preferences_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: true
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_athlete_preferences_location_athlete_fkey"
            columns: ["default_location_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_training_locations"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_athlete_profiles: {
        Row: {
          athlete_id: string
          created_at: string
          date_of_birth: string | null
          dominant_side: string | null
          height_cm: number | null
          profile_notes: string | null
          training_experience_level: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          created_at?: string
          date_of_birth?: string | null
          dominant_side?: string | null
          height_cm?: number | null
          profile_notes?: string | null
          training_experience_level?: string | null
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          created_at?: string
          date_of_birth?: string | null
          dominant_side?: string | null
          height_cm?: number | null
          profile_notes?: string | null
          training_experience_level?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_athlete_profiles_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: true
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_athletes: {
        Row: {
          auth_user_id: string | null
          created_at: string
          created_by_auth_user_id: string
          display_name: string
          id: string
          owner_auth_user_id: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id?: string | null
          created_at?: string
          created_by_auth_user_id?: string
          display_name: string
          id?: string
          owner_auth_user_id?: string
          status?: string
          updated_at?: string
        }
        Update: {
          auth_user_id?: string | null
          created_at?: string
          created_by_auth_user_id?: string
          display_name?: string
          id?: string
          owner_auth_user_id?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      health_biomarker_aliases: {
        Row: {
          canonical_code: string
          created_at: string
          id: string
          mapping_confidence: string
          mapping_version: string
          normalized_alias: string
          provider_name: string | null
          reviewed_by_auth_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          canonical_code: string
          created_at?: string
          id?: string
          mapping_confidence?: string
          mapping_version?: string
          normalized_alias: string
          provider_name?: string | null
          reviewed_by_auth_user_id?: string | null
        }
        Update: {
          canonical_code?: string
          created_at?: string
          id?: string
          mapping_confidence?: string
          mapping_version?: string
          normalized_alias?: string
          provider_name?: string | null
          reviewed_by_auth_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_biomarker_aliases_canonical_code_fkey"
            columns: ["canonical_code"]
            isOneToOne: false
            referencedRelation: "health_biomarker_catalog"
            referencedColumns: ["canonical_code"]
          },
        ]
      }
      health_biomarker_catalog: {
        Row: {
          canonical_code: string
          category: string
          coding_version: string | null
          created_at: string
          display_name: string
          expected_value_type: string
          external_code: string | null
          external_coding_system: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          canonical_code: string
          category: string
          coding_version?: string | null
          created_at?: string
          display_name: string
          expected_value_type?: string
          external_code?: string | null
          external_coding_system?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          canonical_code?: string
          category?: string
          coding_version?: string | null
          created_at?: string
          display_name?: string
          expected_value_type?: string
          external_code?: string | null
          external_coding_system?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      health_biomarker_longitudinal_states: {
        Row: {
          algorithm_version: string
          as_of_date: string
          athlete_id: string
          canonical_code: string
          comparability_status: string
          comparison_unit: string | null
          computed_at: string
          confidence: string
          current_flag: string | null
          current_reference_text: string | null
          direction_status: string
          id: string
          latest_numeric_value: number | null
          latest_result_id: string | null
          observation_count: number
          previous_numeric_value: number | null
          previous_result_id: string | null
          reason_codes: string[]
        }
        ComputedFields: never
        Insert: {
          algorithm_version?: string
          as_of_date: string
          athlete_id: string
          canonical_code: string
          comparability_status: string
          comparison_unit?: string | null
          computed_at?: string
          confidence: string
          current_flag?: string | null
          current_reference_text?: string | null
          direction_status: string
          id?: string
          latest_numeric_value?: number | null
          latest_result_id?: string | null
          observation_count?: number
          previous_numeric_value?: number | null
          previous_result_id?: string | null
          reason_codes?: string[]
        }
        Update: {
          algorithm_version?: string
          as_of_date?: string
          athlete_id?: string
          canonical_code?: string
          comparability_status?: string
          comparison_unit?: string | null
          computed_at?: string
          confidence?: string
          current_flag?: string | null
          current_reference_text?: string | null
          direction_status?: string
          id?: string
          latest_numeric_value?: number | null
          latest_result_id?: string | null
          observation_count?: number
          previous_numeric_value?: number | null
          previous_result_id?: string | null
          reason_codes?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "health_biomarker_longitudinal_states_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_biomarker_longitudinal_states_canonical_code_fkey"
            columns: ["canonical_code"]
            isOneToOne: false
            referencedRelation: "health_biomarker_catalog"
            referencedColumns: ["canonical_code"]
          },
          {
            foreignKeyName: "health_biomarker_longitudinal_states_latest_result_id_fkey"
            columns: ["latest_result_id"]
            isOneToOne: false
            referencedRelation: "health_biomarker_results"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_biomarker_longitudinal_states_previous_result_id_fkey"
            columns: ["previous_result_id"]
            isOneToOne: false
            referencedRelation: "health_biomarker_results"
            referencedColumns: ["id"]
          },
        ]
      }
      health_biomarker_results: {
        Row: {
          athlete_id: string
          canonical_code: string | null
          confidence: string
          created_at: string
          id: string
          lab_report_id: string
          method_text: string | null
          normalized_unit_ucum: string | null
          normalized_value: number | null
          notes: string | null
          numeric_value: number | null
          original_analyte_name: string
          original_flag: string | null
          original_reference_text: string | null
          original_result_text: string
          original_unit: string | null
          reference_high: number | null
          reference_low: number | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          canonical_code?: string | null
          confidence?: string
          created_at?: string
          id?: string
          lab_report_id: string
          method_text?: string | null
          normalized_unit_ucum?: string | null
          normalized_value?: number | null
          notes?: string | null
          numeric_value?: number | null
          original_analyte_name: string
          original_flag?: string | null
          original_reference_text?: string | null
          original_result_text: string
          original_unit?: string | null
          reference_high?: number | null
          reference_low?: number | null
        }
        Update: {
          athlete_id?: string
          canonical_code?: string | null
          confidence?: string
          created_at?: string
          id?: string
          lab_report_id?: string
          method_text?: string | null
          normalized_unit_ucum?: string | null
          normalized_value?: number | null
          notes?: string | null
          numeric_value?: number | null
          original_analyte_name?: string
          original_flag?: string | null
          original_reference_text?: string | null
          original_result_text?: string
          original_unit?: string | null
          reference_high?: number | null
          reference_low?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "health_biomarker_results_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_biomarker_results_canonical_code_fkey"
            columns: ["canonical_code"]
            isOneToOne: false
            referencedRelation: "health_biomarker_catalog"
            referencedColumns: ["canonical_code"]
          },
          {
            foreignKeyName: "health_biomarker_results_report_athlete_fkey"
            columns: ["lab_report_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_lab_reports"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_body_assessments: {
        Row: {
          athlete_id: string
          client_event_id: string | null
          conditions: Json | null
          confidence: string
          created_at: string
          created_by_auth_user_id: string | null
          data_source: string
          id: string
          notes: string | null
          observed_at: string
          observed_on: string
          status: string
          status_changed_at: string | null
          supersedes_assessment_id: string | null
          void_reason: string | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          client_event_id?: string | null
          conditions?: Json | null
          confidence?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          data_source?: string
          id?: string
          notes?: string | null
          observed_at: string
          observed_on: string
          status?: string
          status_changed_at?: string | null
          supersedes_assessment_id?: string | null
          void_reason?: string | null
        }
        Update: {
          athlete_id?: string
          client_event_id?: string | null
          conditions?: Json | null
          confidence?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          data_source?: string
          id?: string
          notes?: string | null
          observed_at?: string
          observed_on?: string
          status?: string
          status_changed_at?: string | null
          supersedes_assessment_id?: string | null
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_body_assessments_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_body_assessments_supersedes_assessment_id_fkey"
            columns: ["supersedes_assessment_id"]
            isOneToOne: false
            referencedRelation: "health_body_assessments"
            referencedColumns: ["id"]
          },
        ]
      }
      health_body_measurements: {
        Row: {
          assessment_id: string
          athlete_id: string
          confidence: string
          created_at: string
          id: string
          method: string
          metric_code: string
          notes: string | null
          unit_code: string
          value: number
        }
        ComputedFields: never
        Insert: {
          assessment_id: string
          athlete_id: string
          confidence?: string
          created_at?: string
          id?: string
          method?: string
          metric_code: string
          notes?: string | null
          unit_code: string
          value: number
        }
        Update: {
          assessment_id?: string
          athlete_id?: string
          confidence?: string
          created_at?: string
          id?: string
          method?: string
          metric_code?: string
          notes?: string | null
          unit_code?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "health_body_measurements_assessment_athlete_fkey"
            columns: ["assessment_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_body_assessments"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_body_measurements_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_body_photo_sets: {
        Row: {
          assessment_id: string | null
          athlete_id: string
          captured_at: string
          captured_on: string
          conditions: Json | null
          created_at: string
          created_by_auth_user_id: string | null
          id: string
          notes: string | null
          protocol_version: string
          status: string
          status_changed_at: string | null
          void_reason: string | null
        }
        ComputedFields: never
        Insert: {
          assessment_id?: string | null
          athlete_id: string
          captured_at?: string
          captured_on: string
          conditions?: Json | null
          created_at?: string
          created_by_auth_user_id?: string | null
          id?: string
          notes?: string | null
          protocol_version?: string
          status?: string
          status_changed_at?: string | null
          void_reason?: string | null
        }
        Update: {
          assessment_id?: string | null
          athlete_id?: string
          captured_at?: string
          captured_on?: string
          conditions?: Json | null
          created_at?: string
          created_by_auth_user_id?: string | null
          id?: string
          notes?: string | null
          protocol_version?: string
          status?: string
          status_changed_at?: string | null
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_body_photo_sets_assessment_athlete_fkey"
            columns: ["assessment_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_body_assessments"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_body_photo_sets_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_body_photos: {
        Row: {
          angle_code: string
          athlete_id: string
          capture_order: number
          created_at: string
          created_by_auth_user_id: string | null
          id: string
          mime_type: string
          notes: string | null
          object_path: string
          photo_set_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          angle_code: string
          athlete_id: string
          capture_order: number
          created_at?: string
          created_by_auth_user_id?: string | null
          id?: string
          mime_type: string
          notes?: string | null
          object_path: string
          photo_set_id: string
          status?: string
        }
        Update: {
          angle_code?: string
          athlete_id?: string
          capture_order?: number
          created_at?: string
          created_by_auth_user_id?: string | null
          id?: string
          mime_type?: string
          notes?: string | null
          object_path?: string
          photo_set_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_body_photos_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_body_photos_set_athlete_fkey"
            columns: ["photo_set_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_body_photo_sets"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_body_rolling_states: {
        Row: {
          algorithm_version: string
          as_of_date: string
          athlete_id: string
          body_fat_change_pct: number | null
          body_fat_first_pct: number | null
          body_fat_latest_pct: number | null
          body_fat_observation_count: number
          computed_at: string
          confidence: string
          coverage_status: string
          id: string
          latest_bmi: number | null
          photo_set_count: number
          reason_codes: string[]
          waist_change_cm: number | null
          waist_first_cm: number | null
          waist_latest_cm: number | null
          waist_observation_count: number
          weight_change_kg: number | null
          weight_first_kg: number | null
          weight_latest_kg: number | null
          weight_method_count: number
          weight_observation_count: number
          weight_trend_kg_per_week: number | null
          window_days: number
          window_start_date: string
        }
        ComputedFields: never
        Insert: {
          algorithm_version?: string
          as_of_date: string
          athlete_id: string
          body_fat_change_pct?: number | null
          body_fat_first_pct?: number | null
          body_fat_latest_pct?: number | null
          body_fat_observation_count?: number
          computed_at?: string
          confidence: string
          coverage_status: string
          id?: string
          latest_bmi?: number | null
          photo_set_count?: number
          reason_codes?: string[]
          waist_change_cm?: number | null
          waist_first_cm?: number | null
          waist_latest_cm?: number | null
          waist_observation_count?: number
          weight_change_kg?: number | null
          weight_first_kg?: number | null
          weight_latest_kg?: number | null
          weight_method_count?: number
          weight_observation_count?: number
          weight_trend_kg_per_week?: number | null
          window_days: number
          window_start_date: string
        }
        Update: {
          algorithm_version?: string
          as_of_date?: string
          athlete_id?: string
          body_fat_change_pct?: number | null
          body_fat_first_pct?: number | null
          body_fat_latest_pct?: number | null
          body_fat_observation_count?: number
          computed_at?: string
          confidence?: string
          coverage_status?: string
          id?: string
          latest_bmi?: number | null
          photo_set_count?: number
          reason_codes?: string[]
          waist_change_cm?: number | null
          waist_first_cm?: number | null
          waist_latest_cm?: number | null
          waist_observation_count?: number
          weight_change_kg?: number | null
          weight_first_kg?: number | null
          weight_latest_kg?: number | null
          weight_method_count?: number
          weight_observation_count?: number
          weight_trend_kg_per_week?: number | null
          window_days?: number
          window_start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_body_rolling_states_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_cch_load_increments: {
        Row: {
          athlete_id: string
          confirmed_at: string
          equipment_label: string
          exercise_id: string
          increment_value: number
          load_unit: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          confirmed_at?: string
          equipment_label: string
          exercise_id: string
          increment_value: number
          load_unit: string
        }
        Update: {
          athlete_id?: string
          confirmed_at?: string
          equipment_label?: string
          exercise_id?: string
          increment_value?: number
          load_unit?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_cch_load_increments_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_cch_load_increments_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "health_exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      health_cch_queue_entries: {
        Row: {
          athlete_id: string
          blocked_reason: string | null
          created_at: string
          created_by_auth_user_id: string | null
          eligible_after: string | null
          id: string
          predecessor_entry_id: string | null
          program_version_id: string
          queue_position: number
          reason_codes: string[]
          session_template_id: string
          source: string
          state: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          blocked_reason?: string | null
          created_at?: string
          created_by_auth_user_id?: string | null
          eligible_after?: string | null
          id?: string
          predecessor_entry_id?: string | null
          program_version_id: string
          queue_position: number
          reason_codes?: string[]
          session_template_id: string
          source?: string
          state?: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          blocked_reason?: string | null
          created_at?: string
          created_by_auth_user_id?: string | null
          eligible_after?: string | null
          id?: string
          predecessor_entry_id?: string | null
          program_version_id?: string
          queue_position?: number
          reason_codes?: string[]
          session_template_id?: string
          source?: string
          state?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_cch_queue_entries_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_cch_queue_entries_predecessor_entry_id_fkey"
            columns: ["predecessor_entry_id"]
            isOneToOne: false
            referencedRelation: "health_cch_queue_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_cch_queue_template_athlete_fkey"
            columns: ["session_template_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_session_templates"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_cch_queue_version_athlete_fkey"
            columns: ["program_version_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_program_versions"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_cch_workout_equipment: {
        Row: {
          athlete_id: string
          confirmed_at: string
          equipment_label: string
          exercise_id: string
          session_id: string
          workout_exercise_id: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          confirmed_at?: string
          equipment_label: string
          exercise_id: string
          session_id: string
          workout_exercise_id: string
        }
        Update: {
          athlete_id?: string
          confirmed_at?: string
          equipment_label?: string
          exercise_id?: string
          session_id?: string
          workout_exercise_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_cch_workout_equipment_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_cch_workout_equipment_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "health_exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_cch_workout_equipment_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "health_workout_sessions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_cch_workout_equipment_workout_exercise_id_fkey"
            columns: ["workout_exercise_id"]
            isOneToOne: true
            referencedRelation: "health_workout_exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      health_clinical_document_extractions: {
        Row: {
          athlete_id: string
          confirmed_at: string | null
          confirmed_by_auth_user_id: string | null
          created_at: string
          created_by_auth_user_id: string | null
          document_id: string
          engine_provider: string | null
          engine_version: string | null
          error_message: string | null
          field_confidences: Json | null
          id: string
          rejected_at: string | null
          rejected_by_auth_user_id: string | null
          status: string
          structured_payload: Json | null
          updated_at: string
          warnings: Json | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          confirmed_at?: string | null
          confirmed_by_auth_user_id?: string | null
          created_at?: string
          created_by_auth_user_id?: string | null
          document_id: string
          engine_provider?: string | null
          engine_version?: string | null
          error_message?: string | null
          field_confidences?: Json | null
          id?: string
          rejected_at?: string | null
          rejected_by_auth_user_id?: string | null
          status?: string
          structured_payload?: Json | null
          updated_at?: string
          warnings?: Json | null
        }
        Update: {
          athlete_id?: string
          confirmed_at?: string | null
          confirmed_by_auth_user_id?: string | null
          created_at?: string
          created_by_auth_user_id?: string | null
          document_id?: string
          engine_provider?: string | null
          engine_version?: string | null
          error_message?: string | null
          field_confidences?: Json | null
          id?: string
          rejected_at?: string | null
          rejected_by_auth_user_id?: string | null
          status?: string
          structured_payload?: Json | null
          updated_at?: string
          warnings?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "health_clinical_document_extractions_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_clinical_extractions_document_athlete_fkey"
            columns: ["document_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_clinical_documents"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_clinical_documents: {
        Row: {
          athlete_id: string
          created_at: string
          created_by_auth_user_id: string | null
          data_source: string
          document_date: string | null
          document_type: string
          id: string
          mime_type: string
          notes: string | null
          object_path: string
          original_filename: string
          provider_name: string | null
          sha256: string | null
          status: string
          status_changed_at: string | null
          supersedes_document_id: string | null
          void_reason: string | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          created_at?: string
          created_by_auth_user_id?: string | null
          data_source?: string
          document_date?: string | null
          document_type: string
          id?: string
          mime_type: string
          notes?: string | null
          object_path: string
          original_filename: string
          provider_name?: string | null
          sha256?: string | null
          status?: string
          status_changed_at?: string | null
          supersedes_document_id?: string | null
          void_reason?: string | null
        }
        Update: {
          athlete_id?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          data_source?: string
          document_date?: string | null
          document_type?: string
          id?: string
          mime_type?: string
          notes?: string | null
          object_path?: string
          original_filename?: string
          provider_name?: string | null
          sha256?: string | null
          status?: string
          status_changed_at?: string | null
          supersedes_document_id?: string | null
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_clinical_documents_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_clinical_documents_supersedes_document_id_fkey"
            columns: ["supersedes_document_id"]
            isOneToOne: false
            referencedRelation: "health_clinical_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      health_consents: {
        Row: {
          actor_auth_user_id: string
          athlete_id: string
          consent_type: string
          created_at: string
          decision: string
          details: Json | null
          id: string
          occurred_at: string
          policy_version: string
        }
        ComputedFields: never
        Insert: {
          actor_auth_user_id?: string
          athlete_id: string
          consent_type: string
          created_at?: string
          decision: string
          details?: Json | null
          id?: string
          occurred_at?: string
          policy_version: string
        }
        Update: {
          actor_auth_user_id?: string
          athlete_id?: string
          consent_type?: string
          created_at?: string
          decision?: string
          details?: Json | null
          id?: string
          occurred_at?: string
          policy_version?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_consents_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_d01_hydration_logs: {
        Row: {
          athlete_id: string
          beverage: string
          container_label: string | null
          created_at: string
          created_by: string
          id: string
          log_date: string
          void_reason: string | null
          voided_at: string | null
          voided_by: string | null
          volume_ml: number
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          beverage: string
          container_label?: string | null
          created_at?: string
          created_by?: string
          id: string
          log_date: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
          volume_ml: number
        }
        Update: {
          athlete_id?: string
          beverage?: string
          container_label?: string | null
          created_at?: string
          created_by?: string
          id?: string
          log_date?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by?: string | null
          volume_ml?: number
        }
        Relationships: [
          {
            foreignKeyName: "health_d01_hydration_logs_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_d01_hydration_preferences: {
        Row: {
          athlete_id: string
          favorites: NonNullable<Json>
          updated_at: string
          updated_by: string
          water_goal_ml: number | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          favorites?: NonNullable<Json>
          updated_at?: string
          updated_by?: string
          water_goal_ml?: number | null
        }
        Update: {
          athlete_id?: string
          favorites?: NonNullable<Json>
          updated_at?: string
          updated_by?: string
          water_goal_ml?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "health_d01_hydration_preferences_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: true
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_d01_meal_intentions: {
        Row: {
          added_fat: string
          athlete_id: string
          consumed_item_id: string | null
          created_at: string
          description: string
          id: string
          meal_type: string
          planned_date: string
          preparation_method: string
          resolved_at: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          added_fat?: string
          athlete_id: string
          consumed_item_id?: string | null
          created_at?: string
          description: string
          id: string
          meal_type: string
          planned_date: string
          preparation_method?: string
          resolved_at?: string | null
          status?: string
        }
        Update: {
          added_fat?: string
          athlete_id?: string
          consumed_item_id?: string | null
          created_at?: string
          description?: string
          id?: string
          meal_type?: string
          planned_date?: string
          preparation_method?: string
          resolved_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_d01_meal_intentions_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_d01_meal_intentions_consumed_item_id_fkey"
            columns: ["consumed_item_id"]
            isOneToOne: false
            referencedRelation: "health_meal_items"
            referencedColumns: ["id"]
          },
        ]
      }
      health_declared_equipment: {
        Row: {
          athlete_id: string
          availability: string
          catalog_equipment_id: string | null
          category: string | null
          created_at: string
          created_by_auth_user_id: string
          display_name: string
          id: string
          location_id: string | null
          notes: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          availability?: string
          catalog_equipment_id?: string | null
          category?: string | null
          created_at?: string
          created_by_auth_user_id?: string
          display_name: string
          id?: string
          location_id?: string | null
          notes?: string | null
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          availability?: string
          catalog_equipment_id?: string | null
          category?: string | null
          created_at?: string
          created_by_auth_user_id?: string
          display_name?: string
          id?: string
          location_id?: string | null
          notes?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_declared_equipment_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_declared_equipment_catalog_equipment_fkey"
            columns: ["catalog_equipment_id"]
            isOneToOne: false
            referencedRelation: "health_equipment_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_declared_equipment_location_athlete_fkey"
            columns: ["location_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_training_locations"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_equipment_catalog: {
        Row: {
          code: string
          created_at: string
          equipment_type: string
          id: string
          increment_profile: Json | null
          is_active: boolean
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          equipment_type: string
          id?: string
          increment_profile?: Json | null
          is_active?: boolean
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          equipment_type?: string
          id?: string
          increment_profile?: Json | null
          is_active?: boolean
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      health_exercise_calibration_profiles: {
        Row: {
          athlete_id: string
          calibration_status: string
          completed_sets: number
          created_at: string
          exercise_id: string
          exposure_sessions: number
          last_exposure_at: string | null
          load_confidence: string
          load_observations: number
          notes: string | null
          rep_response_confidence: string
          rir_confidence: string
          rir_observations: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          calibration_status?: string
          completed_sets?: number
          created_at?: string
          exercise_id: string
          exposure_sessions?: number
          last_exposure_at?: string | null
          load_confidence?: string
          load_observations?: number
          notes?: string | null
          rep_response_confidence?: string
          rir_confidence?: string
          rir_observations?: number
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          calibration_status?: string
          completed_sets?: number
          created_at?: string
          exercise_id?: string
          exposure_sessions?: number
          last_exposure_at?: string | null
          load_confidence?: string
          load_observations?: number
          notes?: string | null
          rep_response_confidence?: string
          rir_confidence?: string
          rir_observations?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_exercise_calibration_profiles_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_exercise_calibration_profiles_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "health_exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      health_exercise_equipment: {
        Row: {
          created_at: string
          equipment_id: string
          exercise_id: string
          requirement_type: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          equipment_id: string
          exercise_id: string
          requirement_type?: string
        }
        Update: {
          created_at?: string
          equipment_id?: string
          exercise_id?: string
          requirement_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_exercise_equipment_equipment_id_fkey"
            columns: ["equipment_id"]
            isOneToOne: false
            referencedRelation: "health_equipment_catalog"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_exercise_equipment_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "health_exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      health_exercise_equivalences: {
        Row: {
          confidence: string
          created_at: string
          equivalence_type: string
          id: string
          notes: string | null
          source_exercise_id: string
          target_exercise_id: string
        }
        ComputedFields: never
        Insert: {
          confidence?: string
          created_at?: string
          equivalence_type: string
          id?: string
          notes?: string | null
          source_exercise_id: string
          target_exercise_id: string
        }
        Update: {
          confidence?: string
          created_at?: string
          equivalence_type?: string
          id?: string
          notes?: string | null
          source_exercise_id?: string
          target_exercise_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_exercise_equivalences_source_exercise_id_fkey"
            columns: ["source_exercise_id"]
            isOneToOne: false
            referencedRelation: "health_exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_exercise_equivalences_target_exercise_id_fkey"
            columns: ["target_exercise_id"]
            isOneToOne: false
            referencedRelation: "health_exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      health_exercise_muscles: {
        Row: {
          contribution_weight: number | null
          created_at: string
          evidence_status: string
          exercise_id: string
          muscle_group_id: string
          notes: string | null
          role: string
        }
        ComputedFields: never
        Insert: {
          contribution_weight?: number | null
          created_at?: string
          evidence_status?: string
          exercise_id: string
          muscle_group_id: string
          notes?: string | null
          role: string
        }
        Update: {
          contribution_weight?: number | null
          created_at?: string
          evidence_status?: string
          exercise_id?: string
          muscle_group_id?: string
          notes?: string | null
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_exercise_muscles_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "health_exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_exercise_muscles_muscle_group_id_fkey"
            columns: ["muscle_group_id"]
            isOneToOne: false
            referencedRelation: "health_muscle_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      health_exercises: {
        Row: {
          code: string
          created_at: string
          fatigue_cost: string | null
          id: string
          instructions: string | null
          is_active: boolean
          laterality: string
          movement_pattern: string
          name: string
          sort_order: number
          stability_demand: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          fatigue_cost?: string | null
          id?: string
          instructions?: string | null
          is_active?: boolean
          laterality?: string
          movement_pattern: string
          name: string
          sort_order?: number
          stability_demand?: string | null
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          fatigue_cost?: string | null
          id?: string
          instructions?: string | null
          is_active?: boolean
          laterality?: string
          movement_pattern?: string
          name?: string
          sort_order?: number
          stability_demand?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      health_food_log_day_events: {
        Row: {
          athlete_id: string
          client_event_id: string | null
          created_by_auth_user_id: string | null
          event_type: string
          food_log_day_id: string
          id: string
          occurred_at: string
          payload: Json | null
          recorded_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          client_event_id?: string | null
          created_by_auth_user_id?: string | null
          event_type: string
          food_log_day_id: string
          id?: string
          occurred_at?: string
          payload?: Json | null
          recorded_at?: string
        }
        Update: {
          athlete_id?: string
          client_event_id?: string | null
          created_by_auth_user_id?: string | null
          event_type?: string
          food_log_day_id?: string
          id?: string
          occurred_at?: string
          payload?: Json | null
          recorded_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_food_log_day_events_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_food_log_day_events_day_athlete_fkey"
            columns: ["food_log_day_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_food_log_days"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_food_log_days: {
        Row: {
          athlete_id: string
          completed_at: string | null
          completeness_status: string
          completion_confirmed_by: string | null
          confidence: string
          confidence_reason_codes: string[]
          confidence_score: number | null
          created_at: string
          id: string
          log_date: string
          notes: string | null
          registration_level: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          completed_at?: string | null
          completeness_status?: string
          completion_confirmed_by?: string | null
          confidence?: string
          confidence_reason_codes?: string[]
          confidence_score?: number | null
          created_at?: string
          id?: string
          log_date: string
          notes?: string | null
          registration_level?: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          completed_at?: string | null
          completeness_status?: string
          completion_confirmed_by?: string | null
          confidence?: string
          confidence_reason_codes?: string[]
          confidence_score?: number | null
          created_at?: string
          id?: string
          log_date?: string
          notes?: string | null
          registration_level?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_food_log_days_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_food_sources: {
        Row: {
          country_code: string | null
          created_at: string
          id: string
          is_active: boolean
          license_label: string | null
          name: string
          provider_type: string
          reference_url: string | null
          release_label: string | null
          source_code: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          country_code?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          license_label?: string | null
          name: string
          provider_type: string
          reference_url?: string | null
          release_label?: string | null
          source_code: string
          updated_at?: string
        }
        Update: {
          country_code?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          license_label?: string | null
          name?: string
          provider_type?: string
          reference_url?: string | null
          release_label?: string | null
          source_code?: string
          updated_at?: string
        }
        Relationships: []
      }
      health_foods: {
        Row: {
          basis_amount: number
          basis_unit: string
          brand: string | null
          canonical_name: string
          carbohydrate_g: number | null
          country_code: string | null
          created_at: string
          data_quality: string
          data_type: string | null
          energy_kcal: number | null
          fat_g: number | null
          fiber_g: number | null
          id: string
          is_active: boolean
          protein_g: number | null
          sodium_mg: number | null
          source_food_key: string
          source_id: string
          source_version: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          basis_amount?: number
          basis_unit?: string
          brand?: string | null
          canonical_name: string
          carbohydrate_g?: number | null
          country_code?: string | null
          created_at?: string
          data_quality?: string
          data_type?: string | null
          energy_kcal?: number | null
          fat_g?: number | null
          fiber_g?: number | null
          id?: string
          is_active?: boolean
          protein_g?: number | null
          sodium_mg?: number | null
          source_food_key: string
          source_id: string
          source_version?: string | null
          updated_at?: string
        }
        Update: {
          basis_amount?: number
          basis_unit?: string
          brand?: string | null
          canonical_name?: string
          carbohydrate_g?: number | null
          country_code?: string | null
          created_at?: string
          data_quality?: string
          data_type?: string | null
          energy_kcal?: number | null
          fat_g?: number | null
          fiber_g?: number | null
          id?: string
          is_active?: boolean
          protein_g?: number | null
          sodium_mg?: number | null
          source_food_key?: string
          source_id?: string
          source_version?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_foods_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "health_food_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      health_goal_phases: {
        Row: {
          athlete_id: string
          created_at: string
          created_by_auth_user_id: string
          ends_on: string | null
          goal_id: string
          id: string
          objective_notes: string | null
          phase_type: string
          starts_on: string | null
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          created_at?: string
          created_by_auth_user_id?: string
          ends_on?: string | null
          goal_id: string
          id?: string
          objective_notes?: string | null
          phase_type: string
          starts_on?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          created_at?: string
          created_by_auth_user_id?: string
          ends_on?: string | null
          goal_id?: string
          id?: string
          objective_notes?: string | null
          phase_type?: string
          starts_on?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_goal_phases_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_goal_phases_goal_athlete_fkey"
            columns: ["goal_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_goals"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_goals: {
        Row: {
          athlete_id: string
          created_at: string
          created_by_auth_user_id: string
          goal_type: string
          id: string
          is_primary: boolean
          notes: string | null
          priority: number
          started_on: string | null
          status: string
          target_date: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          created_at?: string
          created_by_auth_user_id?: string
          goal_type: string
          id?: string
          is_primary?: boolean
          notes?: string | null
          priority?: number
          started_on?: string | null
          status?: string
          target_date?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          created_at?: string
          created_by_auth_user_id?: string
          goal_type?: string
          id?: string
          is_primary?: boolean
          notes?: string | null
          priority?: number
          started_on?: string | null
          status?: string
          target_date?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_goals_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_lab_reports: {
        Row: {
          athlete_id: string
          client_event_id: string | null
          collected_at: string | null
          collection_context: Json | null
          confidence: string
          created_at: string
          created_by_auth_user_id: string | null
          data_source: string
          document_id: string | null
          extraction_id: string | null
          fasting_status: string | null
          id: string
          laboratory_name: string | null
          notes: string | null
          resulted_at: string | null
          status: string
          status_changed_at: string | null
          supersedes_lab_report_id: string | null
          void_reason: string | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          client_event_id?: string | null
          collected_at?: string | null
          collection_context?: Json | null
          confidence?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          data_source?: string
          document_id?: string | null
          extraction_id?: string | null
          fasting_status?: string | null
          id?: string
          laboratory_name?: string | null
          notes?: string | null
          resulted_at?: string | null
          status?: string
          status_changed_at?: string | null
          supersedes_lab_report_id?: string | null
          void_reason?: string | null
        }
        Update: {
          athlete_id?: string
          client_event_id?: string | null
          collected_at?: string | null
          collection_context?: Json | null
          confidence?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          data_source?: string
          document_id?: string | null
          extraction_id?: string | null
          fasting_status?: string | null
          id?: string
          laboratory_name?: string | null
          notes?: string | null
          resulted_at?: string | null
          status?: string
          status_changed_at?: string | null
          supersedes_lab_report_id?: string | null
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_lab_reports_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_lab_reports_document_athlete_fkey"
            columns: ["document_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_clinical_documents"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_lab_reports_extraction_athlete_fkey"
            columns: ["extraction_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_clinical_document_extractions"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_lab_reports_supersedes_lab_report_id_fkey"
            columns: ["supersedes_lab_report_id"]
            isOneToOne: false
            referencedRelation: "health_lab_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      health_meal_item_events: {
        Row: {
          athlete_id: string
          client_event_id: string | null
          created_by_auth_user_id: string | null
          event_type: string
          id: string
          meal_item_id: string
          occurred_at: string
          payload: Json | null
          recorded_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          client_event_id?: string | null
          created_by_auth_user_id?: string | null
          event_type: string
          id?: string
          meal_item_id: string
          occurred_at?: string
          payload?: Json | null
          recorded_at?: string
        }
        Update: {
          athlete_id?: string
          client_event_id?: string | null
          created_by_auth_user_id?: string | null
          event_type?: string
          id?: string
          meal_item_id?: string
          occurred_at?: string
          payload?: Json | null
          recorded_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_meal_item_events_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_meal_item_events_item_athlete_fkey"
            columns: ["meal_item_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_meal_items"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_meal_items: {
        Row: {
          added_fat: string
          athlete_id: string
          basis_amount_snapshot: number | null
          basis_unit_snapshot: string | null
          carbohydrate_g_snapshot: number | null
          confidence: string
          confidence_reason_codes: string[]
          confidence_score: number | null
          correction_reason: string | null
          created_at: string
          created_by_auth_user_id: string | null
          data_quality_snapshot: string | null
          data_source: string
          energy_kcal_snapshot: number | null
          estimation_method: string
          fat_g_snapshot: number | null
          fiber_g_snapshot: number | null
          food_id: string | null
          food_source_id_snapshot: string | null
          household_measure_text: string | null
          id: string
          item_name_snapshot: string
          meal_log_id: string
          preparation_method: string
          preparation_state: string
          protein_g_snapshot: number | null
          quantity: number | null
          recipe_version_id: string | null
          sodium_mg_snapshot: number | null
          source_version_snapshot: string | null
          status: string
          supersedes_item_id: string | null
          unit_code: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          added_fat?: string
          athlete_id: string
          basis_amount_snapshot?: number | null
          basis_unit_snapshot?: string | null
          carbohydrate_g_snapshot?: number | null
          confidence?: string
          confidence_reason_codes?: string[]
          confidence_score?: number | null
          correction_reason?: string | null
          created_at?: string
          created_by_auth_user_id?: string | null
          data_quality_snapshot?: string | null
          data_source: string
          energy_kcal_snapshot?: number | null
          estimation_method: string
          fat_g_snapshot?: number | null
          fiber_g_snapshot?: number | null
          food_id?: string | null
          food_source_id_snapshot?: string | null
          household_measure_text?: string | null
          id?: string
          item_name_snapshot: string
          meal_log_id: string
          preparation_method?: string
          preparation_state?: string
          protein_g_snapshot?: number | null
          quantity?: number | null
          recipe_version_id?: string | null
          sodium_mg_snapshot?: number | null
          source_version_snapshot?: string | null
          status?: string
          supersedes_item_id?: string | null
          unit_code?: string | null
          updated_at?: string
        }
        Update: {
          added_fat?: string
          athlete_id?: string
          basis_amount_snapshot?: number | null
          basis_unit_snapshot?: string | null
          carbohydrate_g_snapshot?: number | null
          confidence?: string
          confidence_reason_codes?: string[]
          confidence_score?: number | null
          correction_reason?: string | null
          created_at?: string
          created_by_auth_user_id?: string | null
          data_quality_snapshot?: string | null
          data_source?: string
          energy_kcal_snapshot?: number | null
          estimation_method?: string
          fat_g_snapshot?: number | null
          fiber_g_snapshot?: number | null
          food_id?: string | null
          food_source_id_snapshot?: string | null
          household_measure_text?: string | null
          id?: string
          item_name_snapshot?: string
          meal_log_id?: string
          preparation_method?: string
          preparation_state?: string
          protein_g_snapshot?: number | null
          quantity?: number | null
          recipe_version_id?: string | null
          sodium_mg_snapshot?: number | null
          source_version_snapshot?: string | null
          status?: string
          supersedes_item_id?: string | null
          unit_code?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_meal_items_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_meal_items_food_id_fkey"
            columns: ["food_id"]
            isOneToOne: false
            referencedRelation: "health_foods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_meal_items_meal_athlete_fkey"
            columns: ["meal_log_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_meal_logs"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_meal_items_recipe_version_id_fkey"
            columns: ["recipe_version_id"]
            isOneToOne: false
            referencedRelation: "health_recipe_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_meal_items_supersedes_athlete_fkey"
            columns: ["supersedes_item_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_meal_items"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_meal_logs: {
        Row: {
          athlete_id: string
          created_at: string
          data_source: string
          food_log_day_id: string
          id: string
          meal_type: string
          notes: string | null
          occurred_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          created_at?: string
          data_source: string
          food_log_day_id: string
          id?: string
          meal_type?: string
          notes?: string | null
          occurred_at?: string | null
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          created_at?: string
          data_source?: string
          food_log_day_id?: string
          id?: string
          meal_type?: string
          notes?: string | null
          occurred_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_meal_logs_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_meal_logs_day_athlete_fkey"
            columns: ["food_log_day_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_food_log_days"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_muscle_groups: {
        Row: {
          code: string
          created_at: string
          id: string
          is_active: boolean
          name: string
          parent_id: string | null
          region: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          parent_id?: string | null
          region: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          parent_id?: string | null
          region?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_muscle_groups_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "health_muscle_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      health_nutrition_daily_states: {
        Row: {
          algorithm_version: string
          athlete_id: string
          calculated_at: string
          carbohydrate_g_consumed: number | null
          carbohydrate_g_max_target: number | null
          carbohydrate_g_min_target: number | null
          carbohydrate_target_status: string
          carbohydrate_unknown_item_count: number
          completeness_status: string
          confidence: string
          confidence_score: number | null
          created_at: string
          energy_kcal_consumed: number | null
          energy_kcal_max_target: number | null
          energy_kcal_min_target: number | null
          energy_target_status: string
          energy_unknown_item_count: number
          fat_g_consumed: number | null
          fat_g_max_target: number | null
          fat_g_min_target: number | null
          fat_target_status: string
          fat_unknown_item_count: number
          fiber_g_consumed: number | null
          fiber_g_max_target: number | null
          fiber_g_min_target: number | null
          fiber_target_status: string
          fiber_unknown_item_count: number
          food_log_day_id: string | null
          id: string
          observed_item_count: number
          observed_meal_count: number
          parameter_set: NonNullable<Json>
          plan_version_id: string | null
          protein_g_consumed: number | null
          protein_g_max_target: number | null
          protein_g_min_target: number | null
          protein_target_status: string
          protein_unknown_item_count: number
          reason_codes: string[]
          registration_level: string | null
          sodium_mg_consumed: number | null
          sodium_unknown_item_count: number
          state_date: string
          state_status: string
          target_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          algorithm_version?: string
          athlete_id: string
          calculated_at?: string
          carbohydrate_g_consumed?: number | null
          carbohydrate_g_max_target?: number | null
          carbohydrate_g_min_target?: number | null
          carbohydrate_target_status?: string
          carbohydrate_unknown_item_count?: number
          completeness_status?: string
          confidence?: string
          confidence_score?: number | null
          created_at?: string
          energy_kcal_consumed?: number | null
          energy_kcal_max_target?: number | null
          energy_kcal_min_target?: number | null
          energy_target_status?: string
          energy_unknown_item_count?: number
          fat_g_consumed?: number | null
          fat_g_max_target?: number | null
          fat_g_min_target?: number | null
          fat_target_status?: string
          fat_unknown_item_count?: number
          fiber_g_consumed?: number | null
          fiber_g_max_target?: number | null
          fiber_g_min_target?: number | null
          fiber_target_status?: string
          fiber_unknown_item_count?: number
          food_log_day_id?: string | null
          id?: string
          observed_item_count?: number
          observed_meal_count?: number
          parameter_set?: NonNullable<Json>
          plan_version_id?: string | null
          protein_g_consumed?: number | null
          protein_g_max_target?: number | null
          protein_g_min_target?: number | null
          protein_target_status?: string
          protein_unknown_item_count?: number
          reason_codes?: string[]
          registration_level?: string | null
          sodium_mg_consumed?: number | null
          sodium_unknown_item_count?: number
          state_date: string
          state_status?: string
          target_id?: string | null
          updated_at?: string
        }
        Update: {
          algorithm_version?: string
          athlete_id?: string
          calculated_at?: string
          carbohydrate_g_consumed?: number | null
          carbohydrate_g_max_target?: number | null
          carbohydrate_g_min_target?: number | null
          carbohydrate_target_status?: string
          carbohydrate_unknown_item_count?: number
          completeness_status?: string
          confidence?: string
          confidence_score?: number | null
          created_at?: string
          energy_kcal_consumed?: number | null
          energy_kcal_max_target?: number | null
          energy_kcal_min_target?: number | null
          energy_target_status?: string
          energy_unknown_item_count?: number
          fat_g_consumed?: number | null
          fat_g_max_target?: number | null
          fat_g_min_target?: number | null
          fat_target_status?: string
          fat_unknown_item_count?: number
          fiber_g_consumed?: number | null
          fiber_g_max_target?: number | null
          fiber_g_min_target?: number | null
          fiber_target_status?: string
          fiber_unknown_item_count?: number
          food_log_day_id?: string | null
          id?: string
          observed_item_count?: number
          observed_meal_count?: number
          parameter_set?: NonNullable<Json>
          plan_version_id?: string | null
          protein_g_consumed?: number | null
          protein_g_max_target?: number | null
          protein_g_min_target?: number | null
          protein_target_status?: string
          protein_unknown_item_count?: number
          reason_codes?: string[]
          registration_level?: string | null
          sodium_mg_consumed?: number | null
          sodium_unknown_item_count?: number
          state_date?: string
          state_status?: string
          target_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_nutrition_daily_states_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_nutrition_daily_states_day_athlete_fkey"
            columns: ["food_log_day_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_food_log_days"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_nutrition_daily_states_plan_version_athlete_fkey"
            columns: ["plan_version_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_nutrition_plan_versions"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_nutrition_daily_states_target_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "health_nutrition_targets"
            referencedColumns: ["id"]
          },
        ]
      }
      health_nutrition_decisions: {
        Row: {
          algorithm_version: string
          as_of_date: string
          athlete_id: string
          confidence: string
          created_at: string
          created_by_auth_user_id: string | null
          decision_class: string
          decision_code: string
          decision_status: string
          energy_comparable_day_count: number
          energy_target_adherence_ratio: number | null
          evidence_snapshot: NonNullable<Json>
          id: string
          observed_day_count: number
          parameter_set: NonNullable<Json>
          plan_adjustment_reason_codes: string[]
          plan_adjustment_status: string
          plan_version_id: string | null
          protein_comparable_day_count: number
          protein_target_adherence_ratio: number | null
          reason_codes: string[]
          record_status: string
          rolling_confidence: string
          rolling_coverage_status: string
          rolling_state_id: string
          strategy_type: string | null
          sufficient_day_count: number
          supersedes_decision_id: string | null
          target_domain: string
          window_days: number
        }
        ComputedFields: never
        Insert: {
          algorithm_version?: string
          as_of_date: string
          athlete_id: string
          confidence: string
          created_at?: string
          created_by_auth_user_id?: string | null
          decision_class: string
          decision_code: string
          decision_status: string
          energy_comparable_day_count?: number
          energy_target_adherence_ratio?: number | null
          evidence_snapshot: NonNullable<Json>
          id?: string
          observed_day_count?: number
          parameter_set: NonNullable<Json>
          plan_adjustment_reason_codes?: string[]
          plan_adjustment_status?: string
          plan_version_id?: string | null
          protein_comparable_day_count?: number
          protein_target_adherence_ratio?: number | null
          reason_codes?: string[]
          record_status?: string
          rolling_confidence: string
          rolling_coverage_status: string
          rolling_state_id: string
          strategy_type?: string | null
          sufficient_day_count?: number
          supersedes_decision_id?: string | null
          target_domain: string
          window_days: number
        }
        Update: {
          algorithm_version?: string
          as_of_date?: string
          athlete_id?: string
          confidence?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          decision_class?: string
          decision_code?: string
          decision_status?: string
          energy_comparable_day_count?: number
          energy_target_adherence_ratio?: number | null
          evidence_snapshot?: NonNullable<Json>
          id?: string
          observed_day_count?: number
          parameter_set?: NonNullable<Json>
          plan_adjustment_reason_codes?: string[]
          plan_adjustment_status?: string
          plan_version_id?: string | null
          protein_comparable_day_count?: number
          protein_target_adherence_ratio?: number | null
          reason_codes?: string[]
          record_status?: string
          rolling_confidence?: string
          rolling_coverage_status?: string
          rolling_state_id?: string
          strategy_type?: string | null
          sufficient_day_count?: number
          supersedes_decision_id?: string | null
          target_domain?: string
          window_days?: number
        }
        Relationships: [
          {
            foreignKeyName: "health_nutrition_decisions_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_nutrition_decisions_plan_version_id_fkey"
            columns: ["plan_version_id"]
            isOneToOne: false
            referencedRelation: "health_nutrition_plan_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_nutrition_decisions_rolling_state_id_fkey"
            columns: ["rolling_state_id"]
            isOneToOne: false
            referencedRelation: "health_nutrition_rolling_states"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_nutrition_decisions_supersedes_decision_id_fkey"
            columns: ["supersedes_decision_id"]
            isOneToOne: false
            referencedRelation: "health_nutrition_decisions"
            referencedColumns: ["id"]
          },
        ]
      }
      health_nutrition_plan_versions: {
        Row: {
          algorithm_version: string | null
          athlete_id: string
          created_at: string
          created_by_auth_user_id: string
          effective_from: string | null
          effective_to: string | null
          id: string
          parameter_set: Json | null
          plan_id: string
          published_at: string | null
          rationale: string | null
          status: string
          strategy_type: string
          title: string
          updated_at: string
          version_number: number
        }
        ComputedFields: never
        Insert: {
          algorithm_version?: string | null
          athlete_id: string
          created_at?: string
          created_by_auth_user_id?: string
          effective_from?: string | null
          effective_to?: string | null
          id?: string
          parameter_set?: Json | null
          plan_id: string
          published_at?: string | null
          rationale?: string | null
          status?: string
          strategy_type: string
          title: string
          updated_at?: string
          version_number: number
        }
        Update: {
          algorithm_version?: string | null
          athlete_id?: string
          created_at?: string
          created_by_auth_user_id?: string
          effective_from?: string | null
          effective_to?: string | null
          id?: string
          parameter_set?: Json | null
          plan_id?: string
          published_at?: string | null
          rationale?: string | null
          status?: string
          strategy_type?: string
          title?: string
          updated_at?: string
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "health_nutrition_plan_versions_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_nutrition_plan_versions_plan_athlete_fkey"
            columns: ["plan_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_nutrition_plans"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_nutrition_plans: {
        Row: {
          athlete_id: string
          created_at: string
          created_by_auth_user_id: string
          current_version_id: string | null
          goal_id: string | null
          goal_phase_id: string | null
          id: string
          name: string
          notes: string | null
          source: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          created_at?: string
          created_by_auth_user_id?: string
          current_version_id?: string | null
          goal_id?: string | null
          goal_phase_id?: string | null
          id?: string
          name: string
          notes?: string | null
          source?: string
          status?: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          created_at?: string
          created_by_auth_user_id?: string
          current_version_id?: string | null
          goal_id?: string | null
          goal_phase_id?: string | null
          id?: string
          name?: string
          notes?: string | null
          source?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_nutrition_plans_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_nutrition_plans_current_version_fkey"
            columns: ["current_version_id", "id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_nutrition_plan_versions"
            referencedColumns: ["id", "plan_id", "athlete_id"]
          },
          {
            foreignKeyName: "health_nutrition_plans_goal_athlete_fkey"
            columns: ["goal_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_goals"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_nutrition_plans_goal_phase_athlete_fkey"
            columns: ["goal_phase_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_goal_phases"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_nutrition_rolling_states: {
        Row: {
          algorithm_version: string
          athlete_id: string
          avg_carbohydrate_g: number | null
          avg_energy_kcal: number | null
          avg_fat_g: number | null
          avg_fiber_g: number | null
          avg_protein_g: number | null
          calculated_at: string
          calendar_day_count: number
          confidence: string
          coverage_status: string
          created_at: string
          energy_comparable_day_count: number
          energy_in_target_day_count: number
          energy_target_adherence_ratio: number | null
          id: string
          observation_coverage_ratio: number
          observed_day_count: number
          parameter_set: NonNullable<Json>
          partial_day_count: number
          protein_comparable_day_count: number
          protein_in_target_day_count: number
          protein_target_adherence_ratio: number | null
          reason_codes: string[]
          sufficient_coverage_ratio: number
          sufficient_day_count: number
          unobserved_day_count: number
          updated_at: string
          window_days: number
          window_end_date: string
          window_start_date: string
        }
        ComputedFields: never
        Insert: {
          algorithm_version?: string
          athlete_id: string
          avg_carbohydrate_g?: number | null
          avg_energy_kcal?: number | null
          avg_fat_g?: number | null
          avg_fiber_g?: number | null
          avg_protein_g?: number | null
          calculated_at?: string
          calendar_day_count: number
          confidence?: string
          coverage_status?: string
          created_at?: string
          energy_comparable_day_count?: number
          energy_in_target_day_count?: number
          energy_target_adherence_ratio?: number | null
          id?: string
          observation_coverage_ratio?: number
          observed_day_count?: number
          parameter_set?: NonNullable<Json>
          partial_day_count?: number
          protein_comparable_day_count?: number
          protein_in_target_day_count?: number
          protein_target_adherence_ratio?: number | null
          reason_codes?: string[]
          sufficient_coverage_ratio?: number
          sufficient_day_count?: number
          unobserved_day_count?: number
          updated_at?: string
          window_days: number
          window_end_date: string
          window_start_date: string
        }
        Update: {
          algorithm_version?: string
          athlete_id?: string
          avg_carbohydrate_g?: number | null
          avg_energy_kcal?: number | null
          avg_fat_g?: number | null
          avg_fiber_g?: number | null
          avg_protein_g?: number | null
          calculated_at?: string
          calendar_day_count?: number
          confidence?: string
          coverage_status?: string
          created_at?: string
          energy_comparable_day_count?: number
          energy_in_target_day_count?: number
          energy_target_adherence_ratio?: number | null
          id?: string
          observation_coverage_ratio?: number
          observed_day_count?: number
          parameter_set?: NonNullable<Json>
          partial_day_count?: number
          protein_comparable_day_count?: number
          protein_in_target_day_count?: number
          protein_target_adherence_ratio?: number | null
          reason_codes?: string[]
          sufficient_coverage_ratio?: number
          sufficient_day_count?: number
          unobserved_day_count?: number
          updated_at?: string
          window_days?: number
          window_end_date?: string
          window_start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_nutrition_rolling_states_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_nutrition_targets: {
        Row: {
          athlete_id: string
          carbohydrate_g_max: number | null
          carbohydrate_g_min: number | null
          created_at: string
          energy_kcal_max: number | null
          energy_kcal_min: number | null
          fat_g_max: number | null
          fat_g_min: number | null
          fiber_g_max: number | null
          fiber_g_min: number | null
          id: string
          notes: string | null
          plan_version_id: string
          protein_g_max: number | null
          protein_g_min: number | null
          target_basis: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          carbohydrate_g_max?: number | null
          carbohydrate_g_min?: number | null
          created_at?: string
          energy_kcal_max?: number | null
          energy_kcal_min?: number | null
          fat_g_max?: number | null
          fat_g_min?: number | null
          fiber_g_max?: number | null
          fiber_g_min?: number | null
          id?: string
          notes?: string | null
          plan_version_id: string
          protein_g_max?: number | null
          protein_g_min?: number | null
          target_basis?: string | null
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          carbohydrate_g_max?: number | null
          carbohydrate_g_min?: number | null
          created_at?: string
          energy_kcal_max?: number | null
          energy_kcal_min?: number | null
          fat_g_max?: number | null
          fat_g_min?: number | null
          fiber_g_max?: number | null
          fiber_g_min?: number | null
          id?: string
          notes?: string | null
          plan_version_id?: string
          protein_g_max?: number | null
          protein_g_min?: number | null
          target_basis?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_nutrition_targets_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_nutrition_targets_plan_version_athlete_fkey"
            columns: ["plan_version_id", "athlete_id"]
            isOneToOne: true
            referencedRelation: "health_nutrition_plan_versions"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_program_muscle_priorities: {
        Row: {
          athlete_id: string
          created_at: string
          emphasis: string
          muscle_group_id: string
          notes: string | null
          priority_rank: number
          program_version_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          created_at?: string
          emphasis?: string
          muscle_group_id: string
          notes?: string | null
          priority_rank: number
          program_version_id: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          created_at?: string
          emphasis?: string
          muscle_group_id?: string
          notes?: string | null
          priority_rank?: number
          program_version_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_program_muscle_priorities_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_program_muscle_priorities_muscle_group_id_fkey"
            columns: ["muscle_group_id"]
            isOneToOne: false
            referencedRelation: "health_muscle_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_program_muscle_priorities_version_athlete_fkey"
            columns: ["program_version_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_program_versions"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_program_versions: {
        Row: {
          algorithm_version: string | null
          athlete_id: string
          created_at: string
          created_by_auth_user_id: string
          id: string
          parameter_set: Json | null
          program_id: string
          published_at: string | null
          rationale: string | null
          status: string
          title: string
          updated_at: string
          version_number: number
        }
        ComputedFields: never
        Insert: {
          algorithm_version?: string | null
          athlete_id: string
          created_at?: string
          created_by_auth_user_id?: string
          id?: string
          parameter_set?: Json | null
          program_id: string
          published_at?: string | null
          rationale?: string | null
          status?: string
          title: string
          updated_at?: string
          version_number: number
        }
        Update: {
          algorithm_version?: string | null
          athlete_id?: string
          created_at?: string
          created_by_auth_user_id?: string
          id?: string
          parameter_set?: Json | null
          program_id?: string
          published_at?: string | null
          rationale?: string | null
          status?: string
          title?: string
          updated_at?: string
          version_number?: number
        }
        Relationships: [
          {
            foreignKeyName: "health_program_versions_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_program_versions_program_athlete_fkey"
            columns: ["program_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_programs"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_programs: {
        Row: {
          athlete_id: string
          created_at: string
          created_by_auth_user_id: string
          current_version_id: string | null
          goal_id: string | null
          goal_phase_id: string | null
          id: string
          name: string
          notes: string | null
          source: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          created_at?: string
          created_by_auth_user_id?: string
          current_version_id?: string | null
          goal_id?: string | null
          goal_phase_id?: string | null
          id?: string
          name: string
          notes?: string | null
          source?: string
          status?: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          created_at?: string
          created_by_auth_user_id?: string
          current_version_id?: string | null
          goal_id?: string | null
          goal_phase_id?: string | null
          id?: string
          name?: string
          notes?: string | null
          source?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_programs_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_programs_current_version_fkey"
            columns: ["current_version_id", "id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_program_versions"
            referencedColumns: ["id", "program_id", "athlete_id"]
          },
          {
            foreignKeyName: "health_programs_goal_athlete_fkey"
            columns: ["goal_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_goals"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_programs_goal_phase_athlete_fkey"
            columns: ["goal_phase_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_goal_phases"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_recipe_ingredient_snapshots: {
        Row: {
          athlete_id: string | null
          basis_amount_snapshot: number | null
          basis_unit_snapshot: string | null
          carbohydrate_g_snapshot: number | null
          created_at: string
          data_quality_snapshot: string | null
          energy_kcal_snapshot: number | null
          fat_g_snapshot: number | null
          fiber_g_snapshot: number | null
          food_id: string
          food_name_snapshot: string
          food_source_id_snapshot: string | null
          id: string
          protein_g_snapshot: number | null
          quantity: number
          recipe_ingredient_id: string
          recipe_version_id: string
          sodium_mg_snapshot: number | null
          source_version_snapshot: string | null
          unit_code: string
        }
        ComputedFields: never
        Insert: {
          athlete_id?: string | null
          basis_amount_snapshot?: number | null
          basis_unit_snapshot?: string | null
          carbohydrate_g_snapshot?: number | null
          created_at?: string
          data_quality_snapshot?: string | null
          energy_kcal_snapshot?: number | null
          fat_g_snapshot?: number | null
          fiber_g_snapshot?: number | null
          food_id: string
          food_name_snapshot: string
          food_source_id_snapshot?: string | null
          id?: string
          protein_g_snapshot?: number | null
          quantity: number
          recipe_ingredient_id: string
          recipe_version_id: string
          sodium_mg_snapshot?: number | null
          source_version_snapshot?: string | null
          unit_code: string
        }
        Update: {
          athlete_id?: string | null
          basis_amount_snapshot?: number | null
          basis_unit_snapshot?: string | null
          carbohydrate_g_snapshot?: number | null
          created_at?: string
          data_quality_snapshot?: string | null
          energy_kcal_snapshot?: number | null
          fat_g_snapshot?: number | null
          fiber_g_snapshot?: number | null
          food_id?: string
          food_name_snapshot?: string
          food_source_id_snapshot?: string | null
          id?: string
          protein_g_snapshot?: number | null
          quantity?: number
          recipe_ingredient_id?: string
          recipe_version_id?: string
          sodium_mg_snapshot?: number | null
          source_version_snapshot?: string | null
          unit_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_recipe_ingredient_snapshots_food_id_fkey"
            columns: ["food_id"]
            isOneToOne: false
            referencedRelation: "health_foods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_recipe_ingredient_snapshots_recipe_ingredient_id_fkey"
            columns: ["recipe_ingredient_id"]
            isOneToOne: false
            referencedRelation: "health_recipe_ingredients"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_recipe_ingredient_snapshots_recipe_version_id_fkey"
            columns: ["recipe_version_id"]
            isOneToOne: false
            referencedRelation: "health_recipe_versions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_recipe_ingredient_snapshots_version_ingredient_fkey"
            columns: ["recipe_ingredient_id", "recipe_version_id"]
            isOneToOne: false
            referencedRelation: "health_recipe_ingredients"
            referencedColumns: ["id", "recipe_version_id"]
          },
        ]
      }
      health_recipe_ingredients: {
        Row: {
          athlete_id: string | null
          created_at: string
          food_id: string
          id: string
          is_optional: boolean
          notes: string | null
          preparation_state: string
          quantity: number
          recipe_version_id: string
          sequence_order: number
          unit_code: string
        }
        ComputedFields: never
        Insert: {
          athlete_id?: string | null
          created_at?: string
          food_id: string
          id?: string
          is_optional?: boolean
          notes?: string | null
          preparation_state?: string
          quantity: number
          recipe_version_id: string
          sequence_order: number
          unit_code: string
        }
        Update: {
          athlete_id?: string | null
          created_at?: string
          food_id?: string
          id?: string
          is_optional?: boolean
          notes?: string | null
          preparation_state?: string
          quantity?: number
          recipe_version_id?: string
          sequence_order?: number
          unit_code?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_recipe_ingredients_food_id_fkey"
            columns: ["food_id"]
            isOneToOne: false
            referencedRelation: "health_foods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_recipe_ingredients_recipe_version_id_fkey"
            columns: ["recipe_version_id"]
            isOneToOne: false
            referencedRelation: "health_recipe_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      health_recipe_nutrition_snapshots: {
        Row: {
          algorithm_version: string | null
          athlete_id: string | null
          basis_amount: number | null
          basis_unit: string | null
          calculated_at: string
          calculation_method: string
          carbohydrate_g: number | null
          confidence: string
          confidence_reason_codes: string[]
          created_at: string
          energy_kcal: number | null
          fat_g: number | null
          fiber_g: number | null
          id: string
          parameter_set: Json | null
          protein_g: number | null
          recipe_version_id: string
          sodium_mg: number | null
        }
        ComputedFields: never
        Insert: {
          algorithm_version?: string | null
          athlete_id?: string | null
          basis_amount?: number | null
          basis_unit?: string | null
          calculated_at?: string
          calculation_method?: string
          carbohydrate_g?: number | null
          confidence?: string
          confidence_reason_codes?: string[]
          created_at?: string
          energy_kcal?: number | null
          fat_g?: number | null
          fiber_g?: number | null
          id?: string
          parameter_set?: Json | null
          protein_g?: number | null
          recipe_version_id: string
          sodium_mg?: number | null
        }
        Update: {
          algorithm_version?: string | null
          athlete_id?: string | null
          basis_amount?: number | null
          basis_unit?: string | null
          calculated_at?: string
          calculation_method?: string
          carbohydrate_g?: number | null
          confidence?: string
          confidence_reason_codes?: string[]
          created_at?: string
          energy_kcal?: number | null
          fat_g?: number | null
          fiber_g?: number | null
          id?: string
          parameter_set?: Json | null
          protein_g?: number | null
          recipe_version_id?: string
          sodium_mg?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "health_recipe_nutrition_snapshots_recipe_version_id_fkey"
            columns: ["recipe_version_id"]
            isOneToOne: true
            referencedRelation: "health_recipe_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      health_recipe_versions: {
        Row: {
          athlete_id: string | null
          created_at: string
          created_by_auth_user_id: string | null
          id: string
          preparation_notes: string | null
          published_at: string | null
          recipe_id: string
          servings: number | null
          status: string
          title: string
          updated_at: string
          version_number: number
          yield_amount: number | null
          yield_unit: string | null
        }
        ComputedFields: never
        Insert: {
          athlete_id?: string | null
          created_at?: string
          created_by_auth_user_id?: string | null
          id?: string
          preparation_notes?: string | null
          published_at?: string | null
          recipe_id: string
          servings?: number | null
          status?: string
          title: string
          updated_at?: string
          version_number: number
          yield_amount?: number | null
          yield_unit?: string | null
        }
        Update: {
          athlete_id?: string | null
          created_at?: string
          created_by_auth_user_id?: string | null
          id?: string
          preparation_notes?: string | null
          published_at?: string | null
          recipe_id?: string
          servings?: number | null
          status?: string
          title?: string
          updated_at?: string
          version_number?: number
          yield_amount?: number | null
          yield_unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_recipe_versions_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "health_recipes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_recipes: {
        Row: {
          athlete_id: string | null
          created_at: string
          created_by_auth_user_id: string | null
          current_version_id: string | null
          id: string
          name: string
          owner_scope: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id?: string | null
          created_at?: string
          created_by_auth_user_id?: string | null
          current_version_id?: string | null
          id?: string
          name: string
          owner_scope?: string
          status?: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string | null
          created_at?: string
          created_by_auth_user_id?: string | null
          current_version_id?: string | null
          id?: string
          name?: string
          owner_scope?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_recipes_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_recipes_current_version_fkey"
            columns: ["current_version_id"]
            isOneToOne: false
            referencedRelation: "health_recipe_versions"
            referencedColumns: ["id"]
          },
        ]
      }
      health_recovery_checkins: {
        Row: {
          athlete_id: string
          checkin_event_id: string
          client_event_id: string | null
          confidence: string
          created_at: string
          created_by_auth_user_id: string | null
          data_source: string
          id: string
          metric_code: string
          observed_at: string
          observed_on: string
          raw_text: string | null
          scale_version: string
          status: string
          status_changed_at: string | null
          supersedes_checkin_id: string | null
          value_ordinal: number | null
          void_reason: string | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          checkin_event_id: string
          client_event_id?: string | null
          confidence?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          data_source?: string
          id?: string
          metric_code: string
          observed_at: string
          observed_on: string
          raw_text?: string | null
          scale_version?: string
          status?: string
          status_changed_at?: string | null
          supersedes_checkin_id?: string | null
          value_ordinal?: number | null
          void_reason?: string | null
        }
        Update: {
          athlete_id?: string
          checkin_event_id?: string
          client_event_id?: string | null
          confidence?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          data_source?: string
          id?: string
          metric_code?: string
          observed_at?: string
          observed_on?: string
          raw_text?: string | null
          scale_version?: string
          status?: string
          status_changed_at?: string | null
          supersedes_checkin_id?: string | null
          value_ordinal?: number | null
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_recovery_checkins_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_recovery_checkins_supersedes_checkin_id_fkey"
            columns: ["supersedes_checkin_id"]
            isOneToOne: false
            referencedRelation: "health_recovery_checkins"
            referencedColumns: ["id"]
          },
        ]
      }
      health_session_template_exercises: {
        Row: {
          athlete_id: string
          created_at: string
          exercise_id: string
          id: string
          is_optional: boolean
          planned_sets_max: number | null
          planned_sets_min: number | null
          prescription_notes: string | null
          reps_max: number | null
          reps_min: number | null
          rest_seconds: number | null
          rir_target: number | null
          sequence_order: number
          session_template_id: string
          substitution_group: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          created_at?: string
          exercise_id: string
          id?: string
          is_optional?: boolean
          planned_sets_max?: number | null
          planned_sets_min?: number | null
          prescription_notes?: string | null
          reps_max?: number | null
          reps_min?: number | null
          rest_seconds?: number | null
          rir_target?: number | null
          sequence_order: number
          session_template_id: string
          substitution_group?: string | null
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          created_at?: string
          exercise_id?: string
          id?: string
          is_optional?: boolean
          planned_sets_max?: number | null
          planned_sets_min?: number | null
          prescription_notes?: string | null
          reps_max?: number | null
          reps_min?: number | null
          rest_seconds?: number | null
          rir_target?: number | null
          sequence_order?: number
          session_template_id?: string
          substitution_group?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_session_template_exercises_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_session_template_exercises_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "health_exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_session_template_exercises_template_athlete_fkey"
            columns: ["session_template_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_session_templates"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_session_templates: {
        Row: {
          athlete_id: string
          code: string
          created_at: string
          id: string
          name: string
          notes: string | null
          program_version_id: string
          sequence_order: number
          session_kind: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          code: string
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          program_version_id: string
          sequence_order: number
          session_kind?: string
          status?: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          code?: string
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          program_version_id?: string
          sequence_order?: number
          session_kind?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_session_templates_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_session_templates_version_athlete_fkey"
            columns: ["program_version_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_program_versions"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_sleep_device_observations: {
        Row: {
          athlete_id: string
          client_event_id: string | null
          confidence: string
          created_at: string
          created_by_auth_user_id: string | null
          device_model: string | null
          external_id: string | null
          id: string
          metric_code: string
          numeric_value: number
          observed_at: string
          observed_on: string
          provider: string
          provider_algorithm_version: string | null
          raw_metadata: Json | null
          status: string
          status_changed_at: string | null
          unit_code: string
          void_reason: string | null
          window_end_at: string | null
          window_start_at: string | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          client_event_id?: string | null
          confidence?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          device_model?: string | null
          external_id?: string | null
          id?: string
          metric_code: string
          numeric_value: number
          observed_at: string
          observed_on: string
          provider: string
          provider_algorithm_version?: string | null
          raw_metadata?: Json | null
          status?: string
          status_changed_at?: string | null
          unit_code: string
          void_reason?: string | null
          window_end_at?: string | null
          window_start_at?: string | null
        }
        Update: {
          athlete_id?: string
          client_event_id?: string | null
          confidence?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          device_model?: string | null
          external_id?: string | null
          id?: string
          metric_code?: string
          numeric_value?: number
          observed_at?: string
          observed_on?: string
          provider?: string
          provider_algorithm_version?: string | null
          raw_metadata?: Json | null
          status?: string
          status_changed_at?: string | null
          unit_code?: string
          void_reason?: string | null
          window_end_at?: string | null
          window_start_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_sleep_device_observations_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_sleep_periods: {
        Row: {
          athlete_id: string
          awake_during_period_minutes: number | null
          awakenings_count: number | null
          bed_at: string | null
          calculated_sleep_minutes: number | null
          calculated_time_in_bed_minutes: number | null
          client_event_id: string | null
          confidence: string
          created_at: string
          created_by_auth_user_id: string | null
          data_source: string
          declared_sleep_minutes: number | null
          final_wake_at: string | null
          id: string
          notes: string | null
          out_of_bed_at: string | null
          period_type: string
          sleep_date: string
          sleep_start_at: string | null
          status: string
          status_changed_at: string | null
          supersedes_sleep_period_id: string | null
          timezone: string | null
          void_reason: string | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          awake_during_period_minutes?: number | null
          awakenings_count?: number | null
          bed_at?: string | null
          calculated_sleep_minutes?: number | null
          calculated_time_in_bed_minutes?: number | null
          client_event_id?: string | null
          confidence?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          data_source?: string
          declared_sleep_minutes?: number | null
          final_wake_at?: string | null
          id?: string
          notes?: string | null
          out_of_bed_at?: string | null
          period_type?: string
          sleep_date: string
          sleep_start_at?: string | null
          status?: string
          status_changed_at?: string | null
          supersedes_sleep_period_id?: string | null
          timezone?: string | null
          void_reason?: string | null
        }
        Update: {
          athlete_id?: string
          awake_during_period_minutes?: number | null
          awakenings_count?: number | null
          bed_at?: string | null
          calculated_sleep_minutes?: number | null
          calculated_time_in_bed_minutes?: number | null
          client_event_id?: string | null
          confidence?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          data_source?: string
          declared_sleep_minutes?: number | null
          final_wake_at?: string | null
          id?: string
          notes?: string | null
          out_of_bed_at?: string | null
          period_type?: string
          sleep_date?: string
          sleep_start_at?: string | null
          status?: string
          status_changed_at?: string | null
          supersedes_sleep_period_id?: string | null
          timezone?: string | null
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_sleep_periods_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_sleep_periods_supersedes_sleep_period_id_fkey"
            columns: ["supersedes_sleep_period_id"]
            isOneToOne: false
            referencedRelation: "health_sleep_periods"
            referencedColumns: ["id"]
          },
        ]
      }
      health_sleep_recovery_rolling_states: {
        Row: {
          algorithm_version: string
          as_of_date: string
          athlete_id: string
          average_fatigue: number | null
          average_readiness: number | null
          average_recovery: number | null
          average_sleep_minutes: number | null
          average_sleep_quality: number | null
          computed_at: string
          confidence: string
          fatigue_coverage: string
          fatigue_observed_days: number
          id: string
          readiness_coverage: string
          readiness_observed_days: number
          reason_codes: string[]
          recovery_coverage: string
          recovery_observed_days: number
          sleep_duration_coverage: string
          sleep_duration_observed_days: number
          sleep_duration_variability_minutes: number | null
          sleep_quality_coverage: string
          sleep_quality_observed_days: number
          sleep_timing_coverage: string
          sleep_timing_observed_days: number
          window_days: number
          window_start_date: string
        }
        ComputedFields: never
        Insert: {
          algorithm_version?: string
          as_of_date: string
          athlete_id: string
          average_fatigue?: number | null
          average_readiness?: number | null
          average_recovery?: number | null
          average_sleep_minutes?: number | null
          average_sleep_quality?: number | null
          computed_at?: string
          confidence: string
          fatigue_coverage: string
          fatigue_observed_days?: number
          id?: string
          readiness_coverage: string
          readiness_observed_days?: number
          reason_codes?: string[]
          recovery_coverage: string
          recovery_observed_days?: number
          sleep_duration_coverage: string
          sleep_duration_observed_days?: number
          sleep_duration_variability_minutes?: number | null
          sleep_quality_coverage: string
          sleep_quality_observed_days?: number
          sleep_timing_coverage: string
          sleep_timing_observed_days?: number
          window_days: number
          window_start_date: string
        }
        Update: {
          algorithm_version?: string
          as_of_date?: string
          athlete_id?: string
          average_fatigue?: number | null
          average_readiness?: number | null
          average_recovery?: number | null
          average_sleep_minutes?: number | null
          average_sleep_quality?: number | null
          computed_at?: string
          confidence?: string
          fatigue_coverage?: string
          fatigue_observed_days?: number
          id?: string
          readiness_coverage?: string
          readiness_observed_days?: number
          reason_codes?: string[]
          recovery_coverage?: string
          recovery_observed_days?: number
          sleep_duration_coverage?: string
          sleep_duration_observed_days?: number
          sleep_duration_variability_minutes?: number | null
          sleep_quality_coverage?: string
          sleep_quality_observed_days?: number
          sleep_timing_coverage?: string
          sleep_timing_observed_days?: number
          window_days?: number
          window_start_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_sleep_recovery_rolling_states_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_training_locations: {
        Row: {
          athlete_id: string
          created_at: string
          created_by_auth_user_id: string
          id: string
          is_primary: boolean
          location_type: string
          name: string
          notes: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          created_at?: string
          created_by_auth_user_id?: string
          id?: string
          is_primary?: boolean
          location_type?: string
          name: string
          notes?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          created_at?: string
          created_by_auth_user_id?: string
          id?: string
          is_primary?: boolean
          location_type?: string
          name?: string
          notes?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_training_locations_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_training_profiles: {
        Row: {
          athlete_id: string
          baseline_state: string
          calibration_active: boolean
          calibration_policy: string
          created_at: string
          created_by_auth_user_id: string | null
          notes: string | null
          overall_data_confidence: string
          recovery_confidence: string
          rir_data_confidence: string
          technical_data_confidence: string
          training_level: string
          training_level_source: string
          updated_at: string
          volume_tolerance_confidence: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          baseline_state?: string
          calibration_active?: boolean
          calibration_policy?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          notes?: string | null
          overall_data_confidence?: string
          recovery_confidence?: string
          rir_data_confidence?: string
          technical_data_confidence?: string
          training_level: string
          training_level_source?: string
          updated_at?: string
          volume_tolerance_confidence?: string
        }
        Update: {
          athlete_id?: string
          baseline_state?: string
          calibration_active?: boolean
          calibration_policy?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          notes?: string | null
          overall_data_confidence?: string
          recovery_confidence?: string
          rir_data_confidence?: string
          technical_data_confidence?: string
          training_level?: string
          training_level_source?: string
          updated_at?: string
          volume_tolerance_confidence?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_training_profiles_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: true
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
        ]
      }
      health_vital_observations: {
        Row: {
          athlete_id: string
          client_event_id: string | null
          condition_text: string | null
          confidence: string
          created_at: string
          created_by_auth_user_id: string | null
          data_source: string
          device_text: string | null
          id: string
          metric_code: string
          numeric_value: number
          observed_at: string
          observed_on: string
          secondary_numeric_value: number | null
          status: string
          status_changed_at: string | null
          supersedes_vital_observation_id: string | null
          unit_code: string
          void_reason: string | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          client_event_id?: string | null
          condition_text?: string | null
          confidence?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          data_source?: string
          device_text?: string | null
          id?: string
          metric_code: string
          numeric_value: number
          observed_at: string
          observed_on: string
          secondary_numeric_value?: number | null
          status?: string
          status_changed_at?: string | null
          supersedes_vital_observation_id?: string | null
          unit_code: string
          void_reason?: string | null
        }
        Update: {
          athlete_id?: string
          client_event_id?: string | null
          condition_text?: string | null
          confidence?: string
          created_at?: string
          created_by_auth_user_id?: string | null
          data_source?: string
          device_text?: string | null
          id?: string
          metric_code?: string
          numeric_value?: number
          observed_at?: string
          observed_on?: string
          secondary_numeric_value?: number | null
          status?: string
          status_changed_at?: string | null
          supersedes_vital_observation_id?: string | null
          unit_code?: string
          void_reason?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_vital_observations_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_vital_observations_supersedes_vital_observation_id_fkey"
            columns: ["supersedes_vital_observation_id"]
            isOneToOne: false
            referencedRelation: "health_vital_observations"
            referencedColumns: ["id"]
          },
        ]
      }
      health_workout_events: {
        Row: {
          athlete_id: string
          client_event_id: string
          created_by_auth_user_id: string | null
          event_type: string
          id: string
          occurred_at: string
          payload: Json | null
          recorded_at: string
          session_id: string
          source: string
          workout_exercise_id: string | null
          workout_set_id: string | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          client_event_id: string
          created_by_auth_user_id?: string | null
          event_type: string
          id?: string
          occurred_at?: string
          payload?: Json | null
          recorded_at?: string
          session_id: string
          source?: string
          workout_exercise_id?: string | null
          workout_set_id?: string | null
        }
        Update: {
          athlete_id?: string
          client_event_id?: string
          created_by_auth_user_id?: string | null
          event_type?: string
          id?: string
          occurred_at?: string
          payload?: Json | null
          recorded_at?: string
          session_id?: string
          source?: string
          workout_exercise_id?: string | null
          workout_set_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_workout_events_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_workout_events_session_athlete_fkey"
            columns: ["session_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_workout_sessions"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_workout_events_workout_exercise_id_fkey"
            columns: ["workout_exercise_id"]
            isOneToOne: false
            referencedRelation: "health_workout_exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_workout_events_workout_set_id_fkey"
            columns: ["workout_set_id"]
            isOneToOne: false
            referencedRelation: "health_workout_sets"
            referencedColumns: ["id"]
          },
        ]
      }
      health_workout_exercises: {
        Row: {
          athlete_id: string
          created_at: string
          exercise_id: string
          id: string
          notes: string | null
          origin: string
          planned_reps_max: number | null
          planned_reps_min: number | null
          planned_rest_seconds: number | null
          planned_rir_target: number | null
          planned_sets_max: number | null
          planned_sets_min: number | null
          replaced_from_exercise_id: string | null
          sequence_order: number
          session_id: string
          status: string
          template_exercise_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          created_at?: string
          exercise_id: string
          id?: string
          notes?: string | null
          origin?: string
          planned_reps_max?: number | null
          planned_reps_min?: number | null
          planned_rest_seconds?: number | null
          planned_rir_target?: number | null
          planned_sets_max?: number | null
          planned_sets_min?: number | null
          replaced_from_exercise_id?: string | null
          sequence_order: number
          session_id: string
          status?: string
          template_exercise_id?: string | null
          updated_at?: string
        }
        Update: {
          athlete_id?: string
          created_at?: string
          exercise_id?: string
          id?: string
          notes?: string | null
          origin?: string
          planned_reps_max?: number | null
          planned_reps_min?: number | null
          planned_rest_seconds?: number | null
          planned_rir_target?: number | null
          planned_sets_max?: number | null
          planned_sets_min?: number | null
          replaced_from_exercise_id?: string | null
          sequence_order?: number
          session_id?: string
          status?: string
          template_exercise_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_workout_exercises_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_workout_exercises_exercise_id_fkey"
            columns: ["exercise_id"]
            isOneToOne: false
            referencedRelation: "health_exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_workout_exercises_replaced_from_exercise_id_fkey"
            columns: ["replaced_from_exercise_id"]
            isOneToOne: false
            referencedRelation: "health_workout_exercises"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_workout_exercises_session_athlete_fkey"
            columns: ["session_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_workout_sessions"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_workout_exercises_template_exercise_id_fkey"
            columns: ["template_exercise_id"]
            isOneToOne: false
            referencedRelation: "health_session_template_exercises"
            referencedColumns: ["id"]
          },
        ]
      }
      health_workout_sessions: {
        Row: {
          athlete_id: string
          created_at: string
          created_by_auth_user_id: string
          ended_at: string | null
          id: string
          notes: string | null
          pause_accumulated_seconds: number
          program_version_id: string | null
          queue_entry_id: string | null
          record_status: string
          session_template_id: string | null
          source: string
          start_client_event_id: string
          started_at: string
          status: string
          timer_paused_at: string | null
          updated_at: string
          void_reason: string | null
          voided_at: string | null
          voided_by_auth_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          created_at?: string
          created_by_auth_user_id?: string
          ended_at?: string | null
          id?: string
          notes?: string | null
          pause_accumulated_seconds?: number
          program_version_id?: string | null
          queue_entry_id?: string | null
          record_status?: string
          session_template_id?: string | null
          source?: string
          start_client_event_id: string
          started_at?: string
          status?: string
          timer_paused_at?: string | null
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by_auth_user_id?: string | null
        }
        Update: {
          athlete_id?: string
          created_at?: string
          created_by_auth_user_id?: string
          ended_at?: string | null
          id?: string
          notes?: string | null
          pause_accumulated_seconds?: number
          program_version_id?: string | null
          queue_entry_id?: string | null
          record_status?: string
          session_template_id?: string | null
          source?: string
          start_client_event_id?: string
          started_at?: string
          status?: string
          timer_paused_at?: string | null
          updated_at?: string
          void_reason?: string | null
          voided_at?: string | null
          voided_by_auth_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_workout_sessions_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_workout_sessions_queue_entry_id_fkey"
            columns: ["queue_entry_id"]
            isOneToOne: false
            referencedRelation: "health_cch_queue_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_workout_sessions_template_athlete_fkey"
            columns: ["session_template_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_session_templates"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_workout_sessions_version_athlete_fkey"
            columns: ["program_version_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_program_versions"
            referencedColumns: ["id", "athlete_id"]
          },
        ]
      }
      health_workout_sets: {
        Row: {
          athlete_id: string
          client_event_id: string
          completed_at: string | null
          created_at: string
          id: string
          load_unit: string
          load_value: number | null
          notes: string | null
          reps: number | null
          rest_seconds: number | null
          rir: number | null
          session_id: string
          set_number: number
          set_type: string
          status: string
          updated_at: string
          work_seconds: number | null
          workout_exercise_id: string
        }
        ComputedFields: never
        Insert: {
          athlete_id: string
          client_event_id: string
          completed_at?: string | null
          created_at?: string
          id?: string
          load_unit?: string
          load_value?: number | null
          notes?: string | null
          reps?: number | null
          rest_seconds?: number | null
          rir?: number | null
          session_id: string
          set_number: number
          set_type?: string
          status?: string
          updated_at?: string
          work_seconds?: number | null
          workout_exercise_id: string
        }
        Update: {
          athlete_id?: string
          client_event_id?: string
          completed_at?: string | null
          created_at?: string
          id?: string
          load_unit?: string
          load_value?: number | null
          notes?: string | null
          reps?: number | null
          rest_seconds?: number | null
          rir?: number | null
          session_id?: string
          set_number?: number
          set_type?: string
          status?: string
          updated_at?: string
          work_seconds?: number | null
          workout_exercise_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "health_workout_sets_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_workout_sets_exercise_session_athlete_fkey"
            columns: ["workout_exercise_id", "session_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_workout_exercises"
            referencedColumns: ["id", "session_id", "athlete_id"]
          },
        ]
      }
      health_workout_timer_intervals: {
        Row: {
          actual_seconds: number | null
          athlete_id: string
          client_event_id: string
          created_at: string
          created_by_auth_user_id: string
          ended_at: string | null
          id: string
          interval_type: string
          notes: string | null
          pause_accumulated_seconds: number
          paused_at: string | null
          session_id: string
          set_number: number | null
          started_at: string
          status: string
          target_seconds: number | null
          updated_at: string
          workout_exercise_id: string | null
          workout_set_id: string | null
        }
        ComputedFields: never
        Insert: {
          actual_seconds?: number | null
          athlete_id: string
          client_event_id: string
          created_at?: string
          created_by_auth_user_id?: string
          ended_at?: string | null
          id?: string
          interval_type: string
          notes?: string | null
          pause_accumulated_seconds?: number
          paused_at?: string | null
          session_id: string
          set_number?: number | null
          started_at?: string
          status?: string
          target_seconds?: number | null
          updated_at?: string
          workout_exercise_id?: string | null
          workout_set_id?: string | null
        }
        Update: {
          actual_seconds?: number | null
          athlete_id?: string
          client_event_id?: string
          created_at?: string
          created_by_auth_user_id?: string
          ended_at?: string | null
          id?: string
          interval_type?: string
          notes?: string | null
          pause_accumulated_seconds?: number
          paused_at?: string | null
          session_id?: string
          set_number?: number | null
          started_at?: string
          status?: string
          target_seconds?: number | null
          updated_at?: string
          workout_exercise_id?: string | null
          workout_set_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "health_workout_timer_intervals_athlete_id_fkey"
            columns: ["athlete_id"]
            isOneToOne: false
            referencedRelation: "health_athletes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "health_workout_timer_intervals_exercise_session_athlete_fkey"
            columns: ["workout_exercise_id", "session_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_workout_exercises"
            referencedColumns: ["id", "session_id", "athlete_id"]
          },
          {
            foreignKeyName: "health_workout_timer_intervals_session_athlete_fkey"
            columns: ["session_id", "athlete_id"]
            isOneToOne: false
            referencedRelation: "health_workout_sessions"
            referencedColumns: ["id", "athlete_id"]
          },
          {
            foreignKeyName: "health_workout_timer_intervals_workout_set_id_fkey"
            columns: ["workout_set_id"]
            isOneToOne: false
            referencedRelation: "health_workout_sets"
            referencedColumns: ["id"]
          },
        ]
      }
      inbox_entries: {
        Row: {
          attachments: NonNullable<Json>
          content: string | null
          created_at: string
          decided_at: string | null
          decision: string | null
          entry_type: string
          estimated_minutes: number | null
          id: string
          linked_task_id: string | null
          media_path: string | null
          media_url: string | null
          planned_bucket: string | null
          related_node_id: string | null
          status: string
          updated_at: string
          user_id: string | null
          user_name: string | null
        }
        ComputedFields: never
        Insert: {
          attachments?: NonNullable<Json>
          content?: string | null
          created_at?: string
          decided_at?: string | null
          decision?: string | null
          entry_type: string
          estimated_minutes?: number | null
          id?: string
          linked_task_id?: string | null
          media_path?: string | null
          media_url?: string | null
          planned_bucket?: string | null
          related_node_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
          user_name?: string | null
        }
        Update: {
          attachments?: NonNullable<Json>
          content?: string | null
          created_at?: string
          decided_at?: string | null
          decision?: string | null
          entry_type?: string
          estimated_minutes?: number | null
          id?: string
          linked_task_id?: string | null
          media_path?: string | null
          media_url?: string | null
          planned_bucket?: string | null
          related_node_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
          user_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inbox_entries_linked_task_id_fkey"
            columns: ["linked_task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_entries_related_node_id_fkey"
            columns: ["related_node_id"]
            isOneToOne: false
            referencedRelation: "nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbox_entries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      integration_webhook_receipts: {
        Row: {
          created_at: string
          deduplication_key: string
          error_message: string | null
          event_type: string | null
          id: string
          processed_at: string | null
          processing_status: string
          provider_instance_ref: string | null
          provider_name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          deduplication_key: string
          error_message?: string | null
          event_type?: string | null
          id?: string
          processed_at?: string | null
          processing_status?: string
          provider_instance_ref?: string | null
          provider_name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          deduplication_key?: string
          error_message?: string | null
          event_type?: string | null
          id?: string
          processed_at?: string | null
          processing_status?: string
          provider_instance_ref?: string | null
          provider_name?: string
          updated_at?: string
        }
        Relationships: []
      }
      inventory: {
        Row: {
          id: string
          location: string
          location_id: string | null
          product_id: string
          quantity: number
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          location?: string
          location_id?: string | null
          product_id: string
          quantity?: number
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          id?: string
          location?: string
          location_id?: string | null
          product_id?: string
          quantity?: number
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      inventory_movements: {
        Row: {
          created_at: string
          created_by: string | null
          event_key: string | null
          from_location: string | null
          id: string
          location: string | null
          movement_type: string
          new_balance: number
          notes: string | null
          previous_balance: number
          product_id: string
          quantity: number
          reference_id: string | null
          reference_type: string | null
          to_location: string | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          event_key?: string | null
          from_location?: string | null
          id?: string
          location?: string | null
          movement_type: string
          new_balance?: number
          notes?: string | null
          previous_balance?: number
          product_id: string
          quantity: number
          reference_id?: string | null
          reference_type?: string | null
          to_location?: string | null
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          event_key?: string | null
          from_location?: string | null
          id?: string
          location?: string | null
          movement_type?: string
          new_balance?: number
          notes?: string | null
          previous_balance?: number
          product_id?: string
          quantity?: number
          reference_id?: string | null
          reference_type?: string | null
          to_location?: string | null
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "inventory_movements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inventory_movements_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          access_key: string | null
          cancellation_reason: string | null
          cancelled_at: string | null
          contact_id: string | null
          created_at: string
          customer_name: string | null
          id: string
          invoice_number: string | null
          invoice_type: string
          issue_date: string | null
          notes: string | null
          operation_nature: string | null
          order_id: string | null
          pdf_url: string | null
          status: string
          updated_at: string
          value: number
          xml_url: string | null
        }
        ComputedFields: never
        Insert: {
          access_key?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          contact_id?: string | null
          created_at?: string
          customer_name?: string | null
          id?: string
          invoice_number?: string | null
          invoice_type?: string
          issue_date?: string | null
          notes?: string | null
          operation_nature?: string | null
          order_id?: string | null
          pdf_url?: string | null
          status?: string
          updated_at?: string
          value?: number
          xml_url?: string | null
        }
        Update: {
          access_key?: string | null
          cancellation_reason?: string | null
          cancelled_at?: string | null
          contact_id?: string | null
          created_at?: string
          customer_name?: string | null
          id?: string
          invoice_number?: string | null
          invoice_type?: string
          issue_date?: string | null
          notes?: string | null
          operation_nature?: string | null
          order_id?: string | null
          pdf_url?: string | null
          status?: string
          updated_at?: string
          value?: number
          xml_url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoices_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      maltodextrina_sealed_events: {
        Row: {
          created_at: string
          created_by: string | null
          event_key: string
          id: string
          movement_type: string
          new_balance: number
          notes: string | null
          previous_balance: number
          reference_id: string
          reference_type: string
          sacks: number
          storage_location_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          event_key: string
          id?: string
          movement_type: string
          new_balance: number
          notes?: string | null
          previous_balance: number
          reference_id: string
          reference_type: string
          sacks: number
          storage_location_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          event_key?: string
          id?: string
          movement_type?: string
          new_balance?: number
          notes?: string | null
          previous_balance?: number
          reference_id?: string
          reference_type?: string
          sacks?: number
          storage_location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "maltodextrina_sealed_events_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: false
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      maltodextrina_sealed_stock: {
        Row: {
          sacks: number
          storage_location_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          sacks?: number
          storage_location_id: string
          updated_at?: string
        }
        Update: {
          sacks?: number
          storage_location_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "maltodextrina_sealed_stock_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: true
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_product_mapping_items: {
        Row: {
          created_at: string
          id: string
          mapping_id: string
          physical_multiplier: number
          position: number
          product_id: string
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          mapping_id: string
          physical_multiplier: number
          position?: number
          product_id: string
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          mapping_id?: string
          physical_multiplier?: number
          position?: number
          product_id?: string
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_product_mapping_items_mapping_id_fkey"
            columns: ["mapping_id"]
            isOneToOne: false
            referencedRelation: "marketplace_product_mappings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_product_mapping_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_product_mapping_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_product_mappings: {
        Row: {
          channel_account_id: string | null
          created_at: string
          external_item_id: string | null
          external_item_key: string
          external_model_id: string | null
          external_product_title: string | null
          external_variation: string | null
          id: string
          marketplace: string
          marketplace_account: string
          physical_multiplier: number
          product_id: string | null
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          channel_account_id?: string | null
          created_at?: string
          external_item_id?: string | null
          external_item_key: string
          external_model_id?: string | null
          external_product_title?: string | null
          external_variation?: string | null
          id?: string
          marketplace: string
          marketplace_account: string
          physical_multiplier?: number
          product_id?: string | null
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          channel_account_id?: string | null
          created_at?: string
          external_item_id?: string | null
          external_item_key?: string
          external_model_id?: string | null
          external_product_title?: string | null
          external_variation?: string | null
          id?: string
          marketplace?: string
          marketplace_account?: string
          physical_multiplier?: number
          product_id?: string | null
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_product_mappings_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_product_mappings_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_product_mappings_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_raw_snapshots: {
        Row: {
          channel_account_id: string | null
          created_at: string
          endpoint: string
          environment: string
          external_entity_id: string
          external_entity_type: string
          id: string
          observed_at: string
          payload: NonNullable<Json>
          payload_hash: string
          request_id: string | null
          source: string
        }
        ComputedFields: never
        Insert: {
          channel_account_id?: string | null
          created_at?: string
          endpoint: string
          environment: string
          external_entity_id: string
          external_entity_type: string
          id?: string
          observed_at?: string
          payload: NonNullable<Json>
          payload_hash: string
          request_id?: string | null
          source: string
        }
        Update: {
          channel_account_id?: string | null
          created_at?: string
          endpoint?: string
          environment?: string
          external_entity_id?: string
          external_entity_type?: string
          id?: string
          observed_at?: string
          payload?: NonNullable<Json>
          payload_hash?: string
          request_id?: string | null
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_raw_snapshots_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_seller_sku_events: {
        Row: {
          actor_auth_user_id: string
          created_at: string
          event_kind: string
          event_note: string | null
          evidence_ref: string | null
          id: string
          mapping_id: string
          request_hash: string
          revision: number
          state_after: NonNullable<Json>
          state_before: Json | null
        }
        ComputedFields: never
        Insert: {
          actor_auth_user_id: string
          created_at?: string
          event_kind: string
          event_note?: string | null
          evidence_ref?: string | null
          id: string
          mapping_id: string
          request_hash: string
          revision: number
          state_after: NonNullable<Json>
          state_before?: Json | null
        }
        Update: {
          actor_auth_user_id?: string
          created_at?: string
          event_kind?: string
          event_note?: string | null
          evidence_ref?: string | null
          id?: string
          mapping_id?: string
          request_hash?: string
          revision?: number
          state_after?: NonNullable<Json>
          state_before?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_seller_sku_events_mapping_id_fkey"
            columns: ["mapping_id"]
            isOneToOne: false
            referencedRelation: "marketplace_seller_sku_state"
            referencedColumns: ["mapping_id"]
          },
        ]
      }
      marketplace_seller_sku_state: {
        Row: {
          canonical_decided_at: string | null
          canonical_decision_source: string
          canonical_sku: string
          created_at: string
          last_evidence_ref: string | null
          mapping_id: string
          observation_kind: string
          observed_at: string | null
          observed_sku: string | null
          observed_source: string | null
          offer_architecture: string
          offer_family: string
          reconciliation_status: string
          revision: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          canonical_decided_at?: string | null
          canonical_decision_source: string
          canonical_sku: string
          created_at?: string
          last_evidence_ref?: string | null
          mapping_id: string
          observation_kind?: string
          observed_at?: string | null
          observed_sku?: string | null
          observed_source?: string | null
          offer_architecture: string
          offer_family: string
          reconciliation_status?: string
          revision?: number
          updated_at?: string
        }
        Update: {
          canonical_decided_at?: string | null
          canonical_decision_source?: string
          canonical_sku?: string
          created_at?: string
          last_evidence_ref?: string | null
          mapping_id?: string
          observation_kind?: string
          observed_at?: string | null
          observed_sku?: string | null
          observed_source?: string | null
          offer_architecture?: string
          offer_family?: string
          reconciliation_status?: string
          revision?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_seller_sku_state_mapping_id_fkey"
            columns: ["mapping_id"]
            isOneToOne: true
            referencedRelation: "marketplace_product_mappings"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_settlement_orders: {
        Row: {
          created_at: string
          fee_value: number
          gross_value: number
          id: string
          net_value: number
          order_id: string
          settlement_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fee_value?: number
          gross_value?: number
          id?: string
          net_value?: number
          order_id: string
          settlement_id: string
        }
        Update: {
          created_at?: string
          fee_value?: number
          gross_value?: number
          id?: string
          net_value?: number
          order_id?: string
          settlement_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_settlement_orders_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_settlement_orders_settlement_id_fkey"
            columns: ["settlement_id"]
            isOneToOne: false
            referencedRelation: "marketplace_settlements"
            referencedColumns: ["id"]
          },
        ]
      }
      marketplace_settlements: {
        Row: {
          channel_account_id: string | null
          created_at: string
          fee_value: number
          financial_account_id: string | null
          gross_value: number
          id: string
          marketplace: string
          marketplace_account: string | null
          net_value: number
          notes: string | null
          platform_id: string | null
          settlement_date: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel_account_id?: string | null
          created_at?: string
          fee_value?: number
          financial_account_id?: string | null
          gross_value?: number
          id?: string
          marketplace: string
          marketplace_account?: string | null
          net_value?: number
          notes?: string | null
          platform_id?: string | null
          settlement_date: string
          status?: string
          updated_at?: string
        }
        Update: {
          channel_account_id?: string | null
          created_at?: string
          fee_value?: number
          financial_account_id?: string | null
          gross_value?: number
          id?: string
          marketplace?: string
          marketplace_account?: string | null
          net_value?: number
          notes?: string | null
          platform_id?: string | null
          settlement_date?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "marketplace_settlements_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_settlements_financial_account_id_fkey"
            columns: ["financial_account_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "marketplace_settlements_platform_id_fkey"
            columns: ["platform_id"]
            isOneToOne: false
            referencedRelation: "digital_platforms"
            referencedColumns: ["id"]
          },
        ]
      }
      meeting_items: {
        Row: {
          created_at: string
          description: string | null
          duration_minutes: number | null
          id: string
          item_type: string
          meeting_id: string
          notes: string | null
          order_index: number
          owner_id: string | null
          status: string
          task_id: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          duration_minutes?: number | null
          id?: string
          item_type?: string
          meeting_id: string
          notes?: string | null
          order_index?: number
          owner_id?: string | null
          status?: string
          task_id?: string | null
          title: string
        }
        Update: {
          created_at?: string
          description?: string | null
          duration_minutes?: number | null
          id?: string
          item_type?: string
          meeting_id?: string
          notes?: string | null
          order_index?: number
          owner_id?: string | null
          status?: string
          task_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "meeting_items_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_items_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_items_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      meeting_participants: {
        Row: {
          confirmed: boolean | null
          id: string
          meeting_id: string
          role: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          confirmed?: boolean | null
          id?: string
          meeting_id: string
          role?: string | null
          user_id: string
        }
        Update: {
          confirmed?: boolean | null
          id?: string
          meeting_id?: string
          role?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "meeting_participants_meeting_id_fkey"
            columns: ["meeting_id"]
            isOneToOne: false
            referencedRelation: "meetings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "meeting_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      meetings: {
        Row: {
          created_at: string
          decisions: string | null
          duration_minutes: number
          id: string
          location: string | null
          meeting_date: string
          notes: string | null
          objective: string | null
          owner_id: string | null
          start_time: string
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          decisions?: string | null
          duration_minutes?: number
          id?: string
          location?: string | null
          meeting_date: string
          notes?: string | null
          objective?: string | null
          owner_id?: string | null
          start_time: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          decisions?: string | null
          duration_minutes?: number
          id?: string
          location?: string | null
          meeting_date?: string
          notes?: string | null
          objective?: string | null
          owner_id?: string | null
          start_time?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "meetings_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      monthly_goals: {
        Row: {
          achieved_value: number
          created_at: string
          goal_type: string
          id: string
          month: number
          target_value: number
          updated_at: string
          user_id: string | null
          year: number
        }
        ComputedFields: never
        Insert: {
          achieved_value?: number
          created_at?: string
          goal_type: string
          id?: string
          month: number
          target_value?: number
          updated_at?: string
          user_id?: string | null
          year: number
        }
        Update: {
          achieved_value?: number
          created_at?: string
          goal_type?: string
          id?: string
          month?: number
          target_value?: number
          updated_at?: string
          user_id?: string | null
          year?: number
        }
        Relationships: []
      }
      nodes: {
        Row: {
          color: string
          created_at: string
          id: string
          is_active: boolean
          is_visible: boolean
          media_urls: Json | null
          node_type: string | null
          order_index: number
          parent_id: string | null
          responsible_user_id: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          color: string
          created_at?: string
          id?: string
          is_active?: boolean
          is_visible?: boolean
          media_urls?: Json | null
          node_type?: string | null
          order_index?: number
          parent_id?: string | null
          responsible_user_id?: string | null
          title: string
        }
        Update: {
          color?: string
          created_at?: string
          id?: string
          is_active?: boolean
          is_visible?: boolean
          media_urls?: Json | null
          node_type?: string | null
          order_index?: number
          parent_id?: string | null
          responsible_user_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "nodes_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nodes_responsible_user_id_fkey"
            columns: ["responsible_user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_ac01_authority_grants: {
        Row: {
          authority_kind: string
          authority_source_locator: string
          contribution_kind: string
          delegate_auth_uid: string
          effective_from: string
          effective_until: string | null
          evidence_ref: string
          granted_by_auth_uid: string
          id: string
          mandate_record_id: string
          module_id: string
          recorded_at: string
          specialist_role: string
          supersedes_grant_id: string | null
        }
        ComputedFields: never
        Insert: {
          authority_kind: string
          authority_source_locator: string
          contribution_kind: string
          delegate_auth_uid: string
          effective_from: string
          effective_until?: string | null
          evidence_ref: string
          granted_by_auth_uid: string
          id?: string
          mandate_record_id: string
          module_id: string
          recorded_at?: string
          specialist_role: string
          supersedes_grant_id?: string | null
        }
        Update: {
          authority_kind?: string
          authority_source_locator?: string
          contribution_kind?: string
          delegate_auth_uid?: string
          effective_from?: string
          effective_until?: string | null
          evidence_ref?: string
          granted_by_auth_uid?: string
          id?: string
          mandate_record_id?: string
          module_id?: string
          recorded_at?: string
          specialist_role?: string
          supersedes_grant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_ac01_authority_grants_mandate_record_id_fkey"
            columns: ["mandate_record_id"]
            isOneToOne: false
            referencedRelation: "nucleo_specialist_mandate_records"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_ac01_authority_grants_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_ac01_authority_grants_supersedes_grant_id_fkey"
            columns: ["supersedes_grant_id"]
            isOneToOne: false
            referencedRelation: "nucleo_ac01_authority_grants"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_ac01_authority_revocations: {
        Row: {
          authority_decision_ref: string
          authority_grant_id: string
          authority_source_locator: string
          id: string
          reason: string
          recorded_at: string
          request_id: string
          revocation_kind: string
          revoked_by_auth_uid: string
        }
        ComputedFields: never
        Insert: {
          authority_decision_ref: string
          authority_grant_id: string
          authority_source_locator: string
          id?: string
          reason: string
          recorded_at?: string
          request_id: string
          revocation_kind: string
          revoked_by_auth_uid: string
        }
        Update: {
          authority_decision_ref?: string
          authority_grant_id?: string
          authority_source_locator?: string
          id?: string
          reason?: string
          recorded_at?: string
          request_id?: string
          revocation_kind?: string
          revoked_by_auth_uid?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_ac01_authority_revocations_authority_grant_id_fkey"
            columns: ["authority_grant_id"]
            isOneToOne: true
            referencedRelation: "nucleo_ac01_authority_grants"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_ac01_decision_acts: {
        Row: {
          authority_decision_ref: string
          authority_grant_id: string
          contribution_id: string
          decided_by_auth_uid: string
          decision_request_id: string
          id: string
          outcome: string
          reasoning: string
          recorded_at: string
          request_id: string
        }
        ComputedFields: never
        Insert: {
          authority_decision_ref: string
          authority_grant_id: string
          contribution_id: string
          decided_by_auth_uid: string
          decision_request_id: string
          id?: string
          outcome: string
          reasoning: string
          recorded_at?: string
          request_id: string
        }
        Update: {
          authority_decision_ref?: string
          authority_grant_id?: string
          contribution_id?: string
          decided_by_auth_uid?: string
          decision_request_id?: string
          id?: string
          outcome?: string
          reasoning?: string
          recorded_at?: string
          request_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_ac01_decision_acts_authority_grant_id_fkey"
            columns: ["authority_grant_id"]
            isOneToOne: false
            referencedRelation: "nucleo_ac01_authority_grants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_ac01_decision_acts_contribution_id_fkey"
            columns: ["contribution_id"]
            isOneToOne: false
            referencedRelation: "nucleo_specialist_contributions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_ac01_decision_acts_decision_request_id_fkey"
            columns: ["decision_request_id"]
            isOneToOne: true
            referencedRelation: "nucleo_ac01_decision_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_ac01_decision_requests: {
        Row: {
          authority_decision_ref: string
          authority_source_locator: string
          candidate_decider_auth_uid: string | null
          contribution_id: string
          id: string
          justification: string
          module_id: string
          recorded_at: string
          request_id: string
          requested_outcome: string
          review_event_id: string
          submitter_auth_uid: string
        }
        ComputedFields: never
        Insert: {
          authority_decision_ref?: string
          authority_source_locator: string
          candidate_decider_auth_uid?: string | null
          contribution_id: string
          id?: string
          justification: string
          module_id: string
          recorded_at?: string
          request_id: string
          requested_outcome: string
          review_event_id: string
          submitter_auth_uid: string
        }
        Update: {
          authority_decision_ref?: string
          authority_source_locator?: string
          candidate_decider_auth_uid?: string | null
          contribution_id?: string
          id?: string
          justification?: string
          module_id?: string
          recorded_at?: string
          request_id?: string
          requested_outcome?: string
          review_event_id?: string
          submitter_auth_uid?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_ac01_decision_requests_contribution_id_fkey"
            columns: ["contribution_id"]
            isOneToOne: false
            referencedRelation: "nucleo_specialist_contributions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_ac01_decision_requests_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_ac01_decision_requests_review_event_id_fkey"
            columns: ["review_event_id"]
            isOneToOne: false
            referencedRelation: "nucleo_ac01_review_events"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_ac01_publication_events: {
        Row: {
          contribution_id: string
          decision_act_id: string
          executed_by_auth_uid: string
          executor_grant_id: string
          id: string
          previous_publication_id: string | null
          publication_note: string
          recorded_at: string
          request_id: string
        }
        ComputedFields: never
        Insert: {
          contribution_id: string
          decision_act_id: string
          executed_by_auth_uid: string
          executor_grant_id: string
          id?: string
          previous_publication_id?: string | null
          publication_note: string
          recorded_at?: string
          request_id: string
        }
        Update: {
          contribution_id?: string
          decision_act_id?: string
          executed_by_auth_uid?: string
          executor_grant_id?: string
          id?: string
          previous_publication_id?: string | null
          publication_note?: string
          recorded_at?: string
          request_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_ac01_publication_events_contribution_id_fkey"
            columns: ["contribution_id"]
            isOneToOne: false
            referencedRelation: "nucleo_specialist_contributions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_ac01_publication_events_decision_act_id_fkey"
            columns: ["decision_act_id"]
            isOneToOne: true
            referencedRelation: "nucleo_ac01_decision_acts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_ac01_publication_events_executor_grant_id_fkey"
            columns: ["executor_grant_id"]
            isOneToOne: false
            referencedRelation: "nucleo_ac01_authority_grants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_ac01_publication_events_previous_publication_id_fkey"
            columns: ["previous_publication_id"]
            isOneToOne: false
            referencedRelation: "nucleo_ac01_publication_events"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_ac01_review_events: {
        Row: {
          actor_auth_uid: string
          body: string
          contribution_id: string
          event_kind: string
          id: string
          module_id: string
          recorded_at: string
          request_id: string
        }
        ComputedFields: never
        Insert: {
          actor_auth_uid: string
          body: string
          contribution_id: string
          event_kind: string
          id?: string
          module_id: string
          recorded_at?: string
          request_id: string
        }
        Update: {
          actor_auth_uid?: string
          body?: string
          contribution_id?: string
          event_kind?: string
          id?: string
          module_id?: string
          recorded_at?: string
          request_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_ac01_review_events_contribution_id_fkey"
            columns: ["contribution_id"]
            isOneToOne: false
            referencedRelation: "nucleo_specialist_contributions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_ac01_review_events_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_collaboration_requests: {
        Row: {
          expected_result: string
          id: string
          instruction: string
          priority: string
          registration_origin: string
          rejected_at: string | null
          rejected_by: string | null
          rejection_reason: string
          requested_at: string
          source_front_id: string
          source_reference: string
          target_front_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          expected_result: string
          id: string
          instruction: string
          priority: string
          registration_origin?: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string
          requested_at?: string
          source_front_id: string
          source_reference: string
          target_front_id: string
          title: string
        }
        Update: {
          expected_result?: string
          id?: string
          instruction?: string
          priority?: string
          registration_origin?: string
          rejected_at?: string | null
          rejected_by?: string | null
          rejection_reason?: string
          requested_at?: string
          source_front_id?: string
          source_reference?: string
          target_front_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_collaboration_requests_source_front_id_fkey"
            columns: ["source_front_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_collaboration_requests_target_front_id_fkey"
            columns: ["target_front_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_coordination_orders: {
        Row: {
          cancel_reason: string
          collaboration_id: string | null
          evidence: string
          expectation_id: string | null
          expected_result: string
          id: string
          instruction: string
          issued_at: string
          issued_by: string
          module_id: string
          priority: string
          residual: string
          result: string
          return_request: string | null
          status: string
          terminal_actor: string | null
          terminal_at: string | null
          terminal_origin: string | null
          title: string
          workstream_id: string
        }
        ComputedFields: never
        Insert: {
          cancel_reason?: string
          collaboration_id?: string | null
          evidence?: string
          expectation_id?: string | null
          expected_result: string
          id?: string
          instruction: string
          issued_at?: string
          issued_by?: string
          module_id: string
          priority?: string
          residual?: string
          result?: string
          return_request?: string | null
          status?: string
          terminal_actor?: string | null
          terminal_at?: string | null
          terminal_origin?: string | null
          title: string
          workstream_id: string
        }
        Update: {
          cancel_reason?: string
          collaboration_id?: string | null
          evidence?: string
          expectation_id?: string | null
          expected_result?: string
          id?: string
          instruction?: string
          issued_at?: string
          issued_by?: string
          module_id?: string
          priority?: string
          residual?: string
          result?: string
          return_request?: string | null
          status?: string
          terminal_actor?: string | null
          terminal_at?: string | null
          terminal_origin?: string | null
          title?: string
          workstream_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_coordination_orders_collaboration_id_fkey"
            columns: ["collaboration_id"]
            isOneToOne: false
            referencedRelation: "nucleo_collaboration_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_coordination_orders_expectation_id_fkey"
            columns: ["expectation_id"]
            isOneToOne: false
            referencedRelation: "nucleo_manager_expectations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_coordination_orders_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_coordination_orders_workstream_id_fkey"
            columns: ["workstream_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_development_dependencies: {
        Row: {
          created_at: string
          created_by_auth_uid: string | null
          depends_on_id: string
          description: string
          id: string
          workstream_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by_auth_uid?: string | null
          depends_on_id: string
          description?: string
          id?: string
          workstream_id: string
        }
        Update: {
          created_at?: string
          created_by_auth_uid?: string | null
          depends_on_id?: string
          description?: string
          id?: string
          workstream_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_development_dependencies_depends_on_id_fkey"
            columns: ["depends_on_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_development_dependencies_workstream_id_fkey"
            columns: ["workstream_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_development_events: {
        Row: {
          actor_auth_uid: string | null
          after_state: NonNullable<Json>
          before_state: Json | null
          event_type: string
          id: string
          recorded_at: string
          registration_origin: string
          registration_reference: string | null
          registration_request_id: string | null
          workstream_id: string
        }
        ComputedFields: never
        Insert: {
          actor_auth_uid?: string | null
          after_state: NonNullable<Json>
          before_state?: Json | null
          event_type: string
          id?: string
          recorded_at?: string
          registration_origin?: string
          registration_reference?: string | null
          registration_request_id?: string | null
          workstream_id: string
        }
        Update: {
          actor_auth_uid?: string | null
          after_state?: NonNullable<Json>
          before_state?: Json | null
          event_type?: string
          id?: string
          recorded_at?: string
          registration_origin?: string
          registration_reference?: string | null
          registration_request_id?: string | null
          workstream_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_development_events_workstream_id_fkey"
            columns: ["workstream_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_development_evidence: {
        Row: {
          checked_at: string | null
          evidence_note: string
          external_key: string
          id: string
          kind: string
          observed_state: string
          recorded_at: string
          recorded_by_auth_uid: string | null
          reference_url: string | null
          registration_origin: string
          registration_reference: string | null
          registration_request_id: string | null
          repository: string | null
          snapshot: NonNullable<Json>
          source: string
          source_observed_at: string | null
          title: string
          workstream_id: string
        }
        ComputedFields: never
        Insert: {
          checked_at?: string | null
          evidence_note?: string
          external_key: string
          id?: string
          kind: string
          observed_state?: string
          recorded_at?: string
          recorded_by_auth_uid?: string | null
          reference_url?: string | null
          registration_origin?: string
          registration_reference?: string | null
          registration_request_id?: string | null
          repository?: string | null
          snapshot?: NonNullable<Json>
          source: string
          source_observed_at?: string | null
          title: string
          workstream_id: string
        }
        Update: {
          checked_at?: string | null
          evidence_note?: string
          external_key?: string
          id?: string
          kind?: string
          observed_state?: string
          recorded_at?: string
          recorded_by_auth_uid?: string | null
          reference_url?: string | null
          registration_origin?: string
          registration_reference?: string | null
          registration_request_id?: string | null
          repository?: string | null
          snapshot?: NonNullable<Json>
          source?: string
          source_observed_at?: string | null
          title?: string
          workstream_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_development_evidence_workstream_id_fkey"
            columns: ["workstream_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_development_workstreams: {
        Row: {
          acceptance_criteria: string
          achieved_result: string
          blocker: string
          code: string
          created_at: string
          created_by_auth_uid: string | null
          description: string
          evidence_note: string
          evidence_state: string
          expected_result: string
          id: string
          kind: string
          next_action: string
          parent_id: string | null
          priority: string
          result_assessment: string
          result_evidence: string
          result_source: string
          specialist: string
          status: string
          title: string
          updated_at: string
          updated_by_auth_uid: string | null
          user_need: string
        }
        ComputedFields: never
        Insert: {
          acceptance_criteria?: string
          achieved_result?: string
          blocker?: string
          code: string
          created_at?: string
          created_by_auth_uid?: string | null
          description?: string
          evidence_note?: string
          evidence_state?: string
          expected_result?: string
          id?: string
          kind: string
          next_action?: string
          parent_id?: string | null
          priority?: string
          result_assessment?: string
          result_evidence?: string
          result_source?: string
          specialist?: string
          status?: string
          title: string
          updated_at?: string
          updated_by_auth_uid?: string | null
          user_need?: string
        }
        Update: {
          acceptance_criteria?: string
          achieved_result?: string
          blocker?: string
          code?: string
          created_at?: string
          created_by_auth_uid?: string | null
          description?: string
          evidence_note?: string
          evidence_state?: string
          expected_result?: string
          id?: string
          kind?: string
          next_action?: string
          parent_id?: string | null
          priority?: string
          result_assessment?: string
          result_evidence?: string
          result_source?: string
          specialist?: string
          status?: string
          title?: string
          updated_at?: string
          updated_by_auth_uid?: string | null
          user_need?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_development_workstreams_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_document_revisions: {
        Row: {
          content: string
          content_sha256: string
          document_id: string
          id: string
          label: string | null
          recorded_at: string
          recorded_by_auth_uid: string | null
          revision_number: number
          source_version_id: string | null
          tags: string[]
          title: string
        }
        ComputedFields: never
        Insert: {
          content: string
          content_sha256: string
          document_id: string
          id?: string
          label?: string | null
          recorded_at?: string
          recorded_by_auth_uid?: string | null
          revision_number: number
          source_version_id?: string | null
          tags?: string[]
          title: string
        }
        Update: {
          content?: string
          content_sha256?: string
          document_id?: string
          id?: string
          label?: string | null
          recorded_at?: string
          recorded_by_auth_uid?: string | null
          revision_number?: number
          source_version_id?: string | null
          tags?: string[]
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_document_revisions_document_id_fkey"
            columns: ["document_id"]
            isOneToOne: false
            referencedRelation: "nucleo_documents"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_documents: {
        Row: {
          area_id: string
          authority_state: string
          content: string
          content_sha256: string
          created_at: string
          id: string
          import_batch_id: string | null
          legacy_id: string | null
          origin_kind: string
          recorded_at: string
          recorded_by_auth_uid: string | null
          tags: string[]
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          area_id: string
          authority_state?: string
          content: string
          content_sha256: string
          created_at: string
          id?: string
          import_batch_id?: string | null
          legacy_id?: string | null
          origin_kind: string
          recorded_at?: string
          recorded_by_auth_uid?: string | null
          tags?: string[]
          title: string
          updated_at: string
        }
        Update: {
          area_id?: string
          authority_state?: string
          content?: string
          content_sha256?: string
          created_at?: string
          id?: string
          import_batch_id?: string | null
          legacy_id?: string | null
          origin_kind?: string
          recorded_at?: string
          recorded_by_auth_uid?: string | null
          tags?: string[]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_documents_import_batch_id_fkey"
            columns: ["import_batch_id"]
            isOneToOne: false
            referencedRelation: "nucleo_import_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_expectation_decisions: {
        Row: {
          decided_at: string
          decided_by: string
          decision: string
          expectation_id: string
          front_id: string | null
          note: string
          proposal: NonNullable<Json>
          return_request: string
        }
        ComputedFields: never
        Insert: {
          decided_at?: string
          decided_by?: string
          decision: string
          expectation_id: string
          front_id?: string | null
          note: string
          proposal?: NonNullable<Json>
          return_request: string
        }
        Update: {
          decided_at?: string
          decided_by?: string
          decision?: string
          expectation_id?: string
          front_id?: string | null
          note?: string
          proposal?: NonNullable<Json>
          return_request?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_expectation_decisions_expectation_id_fkey"
            columns: ["expectation_id"]
            isOneToOne: true
            referencedRelation: "nucleo_manager_expectations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_expectation_decisions_front_id_fkey"
            columns: ["front_id"]
            isOneToOne: true
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_expectation_stage_acts: {
        Row: {
          act: string
          decided_at: string
          decided_by: string
          delivery_event_id: string
          front_id: string
          note: string
          outcome: string
          scope: string
        }
        ComputedFields: never
        Insert: {
          act: string
          decided_at?: string
          decided_by?: string
          delivery_event_id: string
          front_id: string
          note: string
          outcome: string
          scope?: string
        }
        Update: {
          act?: string
          decided_at?: string
          decided_by?: string
          delivery_event_id?: string
          front_id?: string
          note?: string
          outcome?: string
          scope?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_expectation_stage_acts_delivery_event_id_fkey"
            columns: ["delivery_event_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_expectation_stage_acts_front_id_fkey"
            columns: ["front_id"]
            isOneToOne: false
            referencedRelation: "nucleo_expectation_decisions"
            referencedColumns: ["front_id"]
          },
        ]
      }
      nucleo_import_batches: {
        Row: {
          created_at: string
          exported_at: string
          flags: NonNullable<Json>
          id: string
          imported_at: string | null
          imported_by_auth_uid: string | null
          page_count: number
          source_kind: string
          source_label: string
          source_sha256: string
          state: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          exported_at: string
          flags?: NonNullable<Json>
          id?: string
          imported_at?: string | null
          imported_by_auth_uid?: string | null
          page_count: number
          source_kind: string
          source_label: string
          source_sha256: string
          state?: string
        }
        Update: {
          created_at?: string
          exported_at?: string
          flags?: NonNullable<Json>
          id?: string
          imported_at?: string | null
          imported_by_auth_uid?: string | null
          page_count?: number
          source_kind?: string
          source_label?: string
          source_sha256?: string
          state?: string
        }
        Relationships: []
      }
      nucleo_manager_expectations: {
        Row: {
          created_at: string
          created_by: string
          id: string
          module_id: string
          original_text: string
          priority: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string
          id: string
          module_id: string
          original_text: string
          priority?: string
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          module_id?: string
          original_text?: string
          priority?: string
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_manager_expectations_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_module_knowledge_revisions: {
        Row: {
          authority_state: string
          body: string
          evidence_level: string
          id: string
          module_id: string
          recorded_at: string
          recorded_by_auth_uid: string | null
          registration_origin: string
          registration_reference: string | null
          registration_request_id: string | null
          reviewed_by: string
          section_code: string
          source_reference: string
          title: string
          version_no: number
        }
        ComputedFields: never
        Insert: {
          authority_state?: string
          body: string
          evidence_level?: string
          id?: string
          module_id: string
          recorded_at?: string
          recorded_by_auth_uid?: string | null
          registration_origin?: string
          registration_reference?: string | null
          registration_request_id?: string | null
          reviewed_by?: string
          section_code: string
          source_reference?: string
          title: string
          version_no: number
        }
        Update: {
          authority_state?: string
          body?: string
          evidence_level?: string
          id?: string
          module_id?: string
          recorded_at?: string
          recorded_by_auth_uid?: string | null
          registration_origin?: string
          registration_reference?: string | null
          registration_request_id?: string | null
          reviewed_by?: string
          section_code?: string
          source_reference?: string
          title?: string
          version_no?: number
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_module_knowledge_revisions_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_source_references: {
        Row: {
          authority_state: string
          content_imported: boolean
          created_at: string
          id: string
          provenance_note: string | null
          provider: string
          provider_file_id: string
          recorded_by_auth_uid: string | null
          reference_state: string
          source_access_class: string
          source_checksum_sha256: string | null
          source_mime_type: string
          source_modified_at: string | null
          source_name: string
          source_parent_id: string | null
        }
        ComputedFields: never
        Insert: {
          authority_state?: string
          content_imported?: boolean
          created_at?: string
          id?: string
          provenance_note?: string | null
          provider: string
          provider_file_id: string
          recorded_by_auth_uid?: string | null
          reference_state?: string
          source_access_class?: string
          source_checksum_sha256?: string | null
          source_mime_type: string
          source_modified_at?: string | null
          source_name: string
          source_parent_id?: string | null
        }
        Update: {
          authority_state?: string
          content_imported?: boolean
          created_at?: string
          id?: string
          provenance_note?: string | null
          provider?: string
          provider_file_id?: string
          recorded_by_auth_uid?: string | null
          reference_state?: string
          source_access_class?: string
          source_checksum_sha256?: string | null
          source_mime_type?: string
          source_modified_at?: string | null
          source_name?: string
          source_parent_id?: string | null
        }
        Relationships: []
      }
      nucleo_specialist_contributions: {
        Row: {
          authority_state: string
          contribution_kind: string
          id: string
          lineage_id: string
          module_id: string
          note: string
          parent_revision_id: string | null
          recorded_at: string
          recorded_by_auth_uid: string | null
          registration_origin: string
          registration_reference: string | null
          request_id: string
          source_checksum_sha256: string | null
          source_kind: string
          source_locator: string
          source_reference_id: string | null
          specialist_role: string
          title: string
          version_no: number
          workstream_id: string | null
        }
        ComputedFields: never
        Insert: {
          authority_state?: string
          contribution_kind: string
          id?: string
          lineage_id?: string
          module_id: string
          note?: string
          parent_revision_id?: string | null
          recorded_at?: string
          recorded_by_auth_uid?: string | null
          registration_origin?: string
          registration_reference?: string | null
          request_id: string
          source_checksum_sha256?: string | null
          source_kind: string
          source_locator: string
          source_reference_id?: string | null
          specialist_role: string
          title: string
          version_no?: number
          workstream_id?: string | null
        }
        Update: {
          authority_state?: string
          contribution_kind?: string
          id?: string
          lineage_id?: string
          module_id?: string
          note?: string
          parent_revision_id?: string | null
          recorded_at?: string
          recorded_by_auth_uid?: string | null
          registration_origin?: string
          registration_reference?: string | null
          request_id?: string
          source_checksum_sha256?: string | null
          source_kind?: string
          source_locator?: string
          source_reference_id?: string | null
          specialist_role?: string
          title?: string
          version_no?: number
          workstream_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_specialist_contributions_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_specialist_contributions_parent_revision_id_fkey"
            columns: ["parent_revision_id"]
            isOneToOne: false
            referencedRelation: "nucleo_specialist_contributions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_specialist_contributions_source_reference_id_fkey"
            columns: ["source_reference_id"]
            isOneToOne: false
            referencedRelation: "nucleo_source_references"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_specialist_contributions_workstream_id_fkey"
            columns: ["workstream_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
        ]
      }
      nucleo_specialist_mandate_records: {
        Row: {
          authority_decision_ref: string
          authority_source_url: string
          decided_by_auth_uid: string | null
          decision_note: string
          effective_from: string | null
          effective_until: string | null
          id: string
          method_name: string
          method_version: string
          module_id: string
          record_kind: string
          recorded_at: string
          recorded_by_auth_uid: string | null
          specialist_auth_uid: string | null
          specialist_role: string
          supersedes_record_id: string | null
        }
        ComputedFields: never
        Insert: {
          authority_decision_ref?: string
          authority_source_url?: string
          decided_by_auth_uid?: string | null
          decision_note?: string
          effective_from?: string | null
          effective_until?: string | null
          id?: string
          method_name?: string
          method_version?: string
          module_id: string
          record_kind: string
          recorded_at?: string
          recorded_by_auth_uid?: string | null
          specialist_auth_uid?: string | null
          specialist_role: string
          supersedes_record_id?: string | null
        }
        Update: {
          authority_decision_ref?: string
          authority_source_url?: string
          decided_by_auth_uid?: string | null
          decision_note?: string
          effective_from?: string | null
          effective_until?: string | null
          id?: string
          method_name?: string
          method_version?: string
          module_id?: string
          record_kind?: string
          recorded_at?: string
          recorded_by_auth_uid?: string | null
          specialist_auth_uid?: string | null
          specialist_role?: string
          supersedes_record_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "nucleo_specialist_mandate_records_module_id_fkey"
            columns: ["module_id"]
            isOneToOne: false
            referencedRelation: "nucleo_development_workstreams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "nucleo_specialist_mandate_records_supersedes_record_id_fkey"
            columns: ["supersedes_record_id"]
            isOneToOne: false
            referencedRelation: "nucleo_specialist_mandate_records"
            referencedColumns: ["id"]
          },
        ]
      }
      on_hold_log: {
        Row: {
          action: string
          created_at: string
          id: string
          previous_data: Json | null
          task_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          id?: string
          previous_data?: Json | null
          task_id: string
        }
        Update: {
          action?: string
          created_at?: string
          id?: string
          previous_data?: Json | null
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "on_hold_log_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      operational_incidents: {
        Row: {
          applied_quantity: number
          area: string
          created_at: string
          created_by: string | null
          description: string | null
          event_key: string | null
          expected_quantity: number | null
          id: string
          incident_type: string
          metadata: NonNullable<Json>
          pending_quantity: number
          product_id: string | null
          resolution_note: string | null
          resolved_at: string | null
          resolved_by: string | null
          severity: string
          source_id: string | null
          source_item_id: string | null
          source_type: string | null
          status: string
          title: string
          unit: string | null
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          applied_quantity?: number
          area: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          event_key?: string | null
          expected_quantity?: number | null
          id?: string
          incident_type: string
          metadata?: NonNullable<Json>
          pending_quantity?: number
          product_id?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: string
          source_id?: string | null
          source_item_id?: string | null
          source_type?: string | null
          status?: string
          title: string
          unit?: string | null
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          applied_quantity?: number
          area?: string
          created_at?: string
          created_by?: string | null
          description?: string | null
          event_key?: string | null
          expected_quantity?: number | null
          id?: string
          incident_type?: string
          metadata?: NonNullable<Json>
          pending_quantity?: number
          product_id?: string | null
          resolution_note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          severity?: string
          source_id?: string | null
          source_item_id?: string | null
          source_type?: string | null
          status?: string
          title?: string
          unit?: string | null
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "operational_incidents_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "operational_incidents_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      order_documents: {
        Row: {
          created_at: string
          created_by: string | null
          document_type: string
          file_name: string | null
          file_size: number | null
          file_url: string | null
          id: string
          mime_type: string | null
          order_id: string
          source: string | null
          storage_bucket: string | null
          storage_path: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          document_type: string
          file_name?: string | null
          file_size?: number | null
          file_url?: string | null
          id?: string
          mime_type?: string | null
          order_id: string
          source?: string | null
          storage_bucket?: string | null
          storage_path?: string | null
        }
        Update: {
          created_at?: string
          created_by?: string | null
          document_type?: string
          file_name?: string | null
          file_size?: number | null
          file_url?: string | null
          id?: string
          mime_type?: string | null
          order_id?: string
          source?: string | null
          storage_bucket?: string | null
          storage_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_documents_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_items: {
        Row: {
          commercial_conversion_factor: number | null
          commercial_group_id: string | null
          commercial_presentation_id: string | null
          commercial_presentation_name: string | null
          commercial_quantity: number | null
          commercial_unit_label: string | null
          id: string
          notes: string | null
          order_id: string
          physical_unit_label: string | null
          product_id: string
          quantity: number
          unit_price: number | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          commercial_conversion_factor?: number | null
          commercial_group_id?: string | null
          commercial_presentation_id?: string | null
          commercial_presentation_name?: string | null
          commercial_quantity?: number | null
          commercial_unit_label?: string | null
          id?: string
          notes?: string | null
          order_id: string
          physical_unit_label?: string | null
          product_id: string
          quantity?: number
          unit_price?: number | null
          variant_id?: string | null
        }
        Update: {
          commercial_conversion_factor?: number | null
          commercial_group_id?: string | null
          commercial_presentation_id?: string | null
          commercial_presentation_name?: string | null
          commercial_quantity?: number | null
          commercial_unit_label?: string | null
          id?: string
          notes?: string | null
          order_id?: string
          physical_unit_label?: string | null
          product_id?: string
          quantity?: number
          unit_price?: number | null
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_items_commercial_presentation_id_fkey"
            columns: ["commercial_presentation_id"]
            isOneToOne: false
            referencedRelation: "commercial_presentations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      order_preparation_observations: {
        Row: {
          created_at: string
          created_by: string
          id: string
          materials: NonNullable<Json>
          notes: string
          observed_at: string
          order_id: string
          preparation_seconds: number | null
          previous_id: string | null
          request_key: string
          revision: number
          separation_id: string
          volume_count: number | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by: string
          id?: string
          materials: NonNullable<Json>
          notes: string
          observed_at: string
          order_id: string
          preparation_seconds?: number | null
          previous_id?: string | null
          request_key: string
          revision: number
          separation_id: string
          volume_count?: number | null
        }
        Update: {
          created_at?: string
          created_by?: string
          id?: string
          materials?: NonNullable<Json>
          notes?: string
          observed_at?: string
          order_id?: string
          preparation_seconds?: number | null
          previous_id?: string | null
          request_key?: string
          revision?: number
          separation_id?: string
          volume_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "order_preparation_observations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_preparation_observations_previous_id_fkey"
            columns: ["previous_id"]
            isOneToOne: false
            referencedRelation: "order_preparation_observations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "order_preparation_observations_separation_id_fkey"
            columns: ["separation_id"]
            isOneToOne: false
            referencedRelation: "order_separation"
            referencedColumns: ["id"]
          },
        ]
      }
      order_separation: {
        Row: {
          created_at: string
          finalized_at: string | null
          finalized_by: string | null
          first_printed_at: string | null
          first_printed_by: string | null
          id: string
          logistics_mode: string | null
          operational_destination: string | null
          order_id: string
          print_count: number
          separation_status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          finalized_at?: string | null
          finalized_by?: string | null
          first_printed_at?: string | null
          first_printed_by?: string | null
          id?: string
          logistics_mode?: string | null
          operational_destination?: string | null
          order_id: string
          print_count?: number
          separation_status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          finalized_at?: string | null
          finalized_by?: string | null
          first_printed_at?: string | null
          first_printed_by?: string | null
          id?: string
          logistics_mode?: string | null
          operational_destination?: string | null
          order_id?: string
          print_count?: number
          separation_status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_separation_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          channel: string | null
          channel_account_id: string | null
          contact_id: string | null
          created_at: string
          customer_contact: string | null
          customer_name: string | null
          deleted_at: string | null
          delivery_date: string | null
          delivery_snapshot: NonNullable<Json>
          discount_amount: number
          due_date: string | null
          financial_account_id: string | null
          financial_due_date: string | null
          id: string
          internal_order_number: string
          logistics_mode: string | null
          marketplace_account: string | null
          marketplace_metadata: NonNullable<Json>
          notes: string | null
          operational_destination: string | null
          operational_destination_details: NonNullable<Json>
          operational_status: string
          order_date: string
          order_number: string | null
          order_type: string
          payment_method: string | null
          payment_status: string
          production_date: string | null
          production_notes: string | null
          sale_origin: string | null
          sale_request_key: string | null
          shipping_amount: number
          status: string
          total_value: number | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel?: string | null
          channel_account_id?: string | null
          contact_id?: string | null
          created_at?: string
          customer_contact?: string | null
          customer_name?: string | null
          deleted_at?: string | null
          delivery_date?: string | null
          delivery_snapshot?: NonNullable<Json>
          discount_amount?: number
          due_date?: string | null
          financial_account_id?: string | null
          financial_due_date?: string | null
          id?: string
          internal_order_number: string
          logistics_mode?: string | null
          marketplace_account?: string | null
          marketplace_metadata?: NonNullable<Json>
          notes?: string | null
          operational_destination?: string | null
          operational_destination_details?: NonNullable<Json>
          operational_status?: string
          order_date?: string
          order_number?: string | null
          order_type?: string
          payment_method?: string | null
          payment_status?: string
          production_date?: string | null
          production_notes?: string | null
          sale_origin?: string | null
          sale_request_key?: string | null
          shipping_amount?: number
          status?: string
          total_value?: number | null
          updated_at?: string
        }
        Update: {
          channel?: string | null
          channel_account_id?: string | null
          contact_id?: string | null
          created_at?: string
          customer_contact?: string | null
          customer_name?: string | null
          deleted_at?: string | null
          delivery_date?: string | null
          delivery_snapshot?: NonNullable<Json>
          discount_amount?: number
          due_date?: string | null
          financial_account_id?: string | null
          financial_due_date?: string | null
          id?: string
          internal_order_number?: string
          logistics_mode?: string | null
          marketplace_account?: string | null
          marketplace_metadata?: NonNullable<Json>
          notes?: string | null
          operational_destination?: string | null
          operational_destination_details?: NonNullable<Json>
          operational_status?: string
          order_date?: string
          order_number?: string | null
          order_type?: string
          payment_method?: string | null
          payment_status?: string
          production_date?: string | null
          production_notes?: string | null
          sale_origin?: string | null
          sale_request_key?: string | null
          shipping_amount?: number
          status?: string
          total_value?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "orders_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "orders_financial_account_id_fkey"
            columns: ["financial_account_id"]
            isOneToOne: false
            referencedRelation: "financial_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      p2_four_open_attestations: {
        Row: {
          attested_at: string
          attested_by: string
          container_count: number
          event_key: string
          evidence_note: string
          family: string
          id: string
          opening_action: string
          physical_confirmation: boolean
          result: NonNullable<Json>
          source_event_key: string
          storage_location_id: string
        }
        ComputedFields: never
        Insert: {
          attested_at?: string
          attested_by: string
          container_count: number
          event_key: string
          evidence_note: string
          family: string
          id?: string
          opening_action: string
          physical_confirmation: boolean
          result?: NonNullable<Json>
          source_event_key: string
          storage_location_id: string
        }
        Update: {
          attested_at?: string
          attested_by?: string
          container_count?: number
          event_key?: string
          evidence_note?: string
          family?: string
          id?: string
          opening_action?: string
          physical_confirmation?: boolean
          result?: NonNullable<Json>
          source_event_key?: string
          storage_location_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "p2_four_open_attestations_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: false
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      p2_four_sealed_events: {
        Row: {
          created_at: string
          created_by: string | null
          event_key: string
          id: string
          new_balance: number
          operation: string
          physical_evidence_reference: string
          physical_state: string
          previous_balance: number
          product_id: string
          reference_id: string
          reference_type: string
          storage_location_id: string
          units: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          event_key: string
          id?: string
          new_balance: number
          operation: string
          physical_evidence_reference: string
          physical_state: string
          previous_balance: number
          product_id: string
          reference_id: string
          reference_type: string
          storage_location_id: string
          units: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          event_key?: string
          id?: string
          new_balance?: number
          operation?: string
          physical_evidence_reference?: string
          physical_state?: string
          previous_balance?: number
          product_id?: string
          reference_id?: string
          reference_type?: string
          storage_location_id?: string
          units?: number
        }
        Relationships: [
          {
            foreignKeyName: "p2_four_sealed_events_product_id_storage_location_id_physi_fkey"
            columns: ["product_id", "storage_location_id", "physical_state"]
            isOneToOne: false
            referencedRelation: "p2_four_sealed_stock"
            referencedColumns: [
              "product_id",
              "storage_location_id",
              "physical_state",
            ]
          },
        ]
      }
      p2_four_sealed_stock: {
        Row: {
          physical_state: string
          product_id: string
          storage_location_id: string
          units: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          physical_state: string
          product_id: string
          storage_location_id: string
          units?: number
          updated_at?: string
        }
        Update: {
          physical_state?: string
          product_id?: string
          storage_location_id?: string
          units?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "p2_four_sealed_stock_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "p2_four_sealed_stock_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: false
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      posts: {
        Row: {
          channel_data: Json | null
          channels: Json | null
          checklist: Json | null
          content: string | null
          created_at: string
          id: string
          media_urls: Json | null
          node_id: string | null
          scheduled_date: string | null
          scheduled_time: string | null
          status: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel_data?: Json | null
          channels?: Json | null
          checklist?: Json | null
          content?: string | null
          created_at?: string
          id?: string
          media_urls?: Json | null
          node_id?: string | null
          scheduled_date?: string | null
          scheduled_time?: string | null
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          channel_data?: Json | null
          channels?: Json | null
          checklist?: Json | null
          content?: string | null
          created_at?: string
          id?: string
          media_urls?: Json | null
          node_id?: string | null
          scheduled_date?: string | null
          scheduled_time?: string | null
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "posts_node_id_fkey"
            columns: ["node_id"]
            isOneToOne: false
            referencedRelation: "nodes"
            referencedColumns: ["id"]
          },
        ]
      }
      price_channels: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
        }
        Relationships: []
      }
      price_fee_fields: {
        Row: {
          created_at: string
          field_type: string
          id: string
          is_active: boolean
          name: string
          order_index: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          field_type?: string
          id?: string
          is_active?: boolean
          name: string
          order_index?: number
        }
        Update: {
          created_at?: string
          field_type?: string
          id?: string
          is_active?: boolean
          name?: string
          order_index?: number
        }
        Relationships: []
      }
      price_param_fees: {
        Row: {
          created_at: string
          fee_field_id: string
          id: string
          param_id: string
          value: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fee_field_id: string
          id?: string
          param_id: string
          value?: number
        }
        Update: {
          created_at?: string
          fee_field_id?: string
          id?: string
          param_id?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "price_param_fees_fee_field_id_fkey"
            columns: ["fee_field_id"]
            isOneToOne: false
            referencedRelation: "price_fee_fields"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_param_fees_param_id_fkey"
            columns: ["param_id"]
            isOneToOne: false
            referencedRelation: "price_params"
            referencedColumns: ["id"]
          },
        ]
      }
      price_param_history: {
        Row: {
          changed_at: string
          id: string
          notes: string | null
          param_id: string
          snapshot: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          id?: string
          notes?: string | null
          param_id: string
          snapshot: NonNullable<Json>
        }
        Update: {
          changed_at?: string
          id?: string
          notes?: string | null
          param_id?: string
          snapshot?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "price_param_history_param_id_fkey"
            columns: ["param_id"]
            isOneToOne: false
            referencedRelation: "price_params"
            referencedColumns: ["id"]
          },
        ]
      }
      price_params: {
        Row: {
          channel_id: string
          created_at: string
          extra_fee_pct: number
          id: string
          is_active: boolean
          name: string
          packaging_cost: number
          payment_fee_pct: number
          platform_fee_pct: number
          shipping_cost: number
          store_id: string | null
          target_margin_pct: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          created_at?: string
          extra_fee_pct?: number
          id?: string
          is_active?: boolean
          name: string
          packaging_cost?: number
          payment_fee_pct?: number
          platform_fee_pct?: number
          shipping_cost?: number
          store_id?: string | null
          target_margin_pct?: number
          updated_at?: string
        }
        Update: {
          channel_id?: string
          created_at?: string
          extra_fee_pct?: number
          id?: string
          is_active?: boolean
          name?: string
          packaging_cost?: number
          payment_fee_pct?: number
          platform_fee_pct?: number
          shipping_cost?: number
          store_id?: string | null
          target_margin_pct?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_params_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "price_channels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "price_params_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "price_stores"
            referencedColumns: ["id"]
          },
        ]
      }
      price_simulation_items: {
        Row: {
          created_at: string
          id: string
          order_index: number
          pack_cost: number
          pack_qty: number
          product_name: string
          simulation_id: string
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          order_index?: number
          pack_cost?: number
          pack_qty?: number
          product_name: string
          simulation_id: string
          unit_price?: number
        }
        Update: {
          created_at?: string
          id?: string
          order_index?: number
          pack_cost?: number
          pack_qty?: number
          product_name?: string
          simulation_id?: string
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "price_simulation_items_simulation_id_fkey"
            columns: ["simulation_id"]
            isOneToOne: false
            referencedRelation: "price_simulations"
            referencedColumns: ["id"]
          },
        ]
      }
      price_simulations: {
        Row: {
          created_at: string
          id: string
          name: string
          param_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name?: string
          param_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          param_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_simulations_param_id_fkey"
            columns: ["param_id"]
            isOneToOne: false
            referencedRelation: "price_params"
            referencedColumns: ["id"]
          },
        ]
      }
      price_stores: {
        Row: {
          channel_id: string
          created_at: string
          id: string
          is_active: boolean
          name: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
        }
        Update: {
          channel_id?: string
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
        }
        Relationships: [
          {
            foreignKeyName: "price_stores_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "price_channels"
            referencedColumns: ["id"]
          },
        ]
      }
      processes: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
          unit: string
          updated_at: string
          value_per_unit: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
          unit?: string
          updated_at?: string
          value_per_unit?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
          unit?: string
          updated_at?: string
          value_per_unit?: number
        }
        Relationships: []
      }
      product_batch_recipe_items: {
        Row: {
          component_label: string
          component_product_id: string | null
          component_variant_id: string | null
          created_at: string
          id: string
          mapping_status: string
          notes: string | null
          qty: number | null
          recipe_id: string
          relation: string
          unit: string | null
        }
        ComputedFields: never
        Insert: {
          component_label: string
          component_product_id?: string | null
          component_variant_id?: string | null
          created_at?: string
          id?: string
          mapping_status?: string
          notes?: string | null
          qty?: number | null
          recipe_id: string
          relation?: string
          unit?: string | null
        }
        Update: {
          component_label?: string
          component_product_id?: string | null
          component_variant_id?: string | null
          created_at?: string
          id?: string
          mapping_status?: string
          notes?: string | null
          qty?: number | null
          recipe_id?: string
          relation?: string
          unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_batch_recipe_items_component_product_id_fkey"
            columns: ["component_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_batch_recipe_items_component_variant_id_fkey"
            columns: ["component_variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_batch_recipe_items_recipe_id_fkey"
            columns: ["recipe_id"]
            isOneToOne: false
            referencedRelation: "product_batch_recipes"
            referencedColumns: ["id"]
          },
        ]
      }
      product_batch_recipes: {
        Row: {
          batch_output_qty: number | null
          batch_output_unit: string
          code: string
          created_at: string
          id: string
          name: string
          notes: string | null
          output_product_id: string
          output_variant_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          batch_output_qty?: number | null
          batch_output_unit?: string
          code: string
          created_at?: string
          id?: string
          name: string
          notes?: string | null
          output_product_id: string
          output_variant_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          batch_output_qty?: number | null
          batch_output_unit?: string
          code?: string
          created_at?: string
          id?: string
          name?: string
          notes?: string | null
          output_product_id?: string
          output_variant_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_batch_recipes_output_product_id_fkey"
            columns: ["output_product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_batch_recipes_output_variant_id_fkey"
            columns: ["output_variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      product_categories: {
        Row: {
          attribute_schema: NonNullable<Json>
          color: string | null
          created_at: string
          id: string
          is_active: boolean
          name: string
          order_index: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attribute_schema?: NonNullable<Json>
          color?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          order_index?: number
          updated_at?: string
        }
        Update: {
          attribute_schema?: NonNullable<Json>
          color?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          order_index?: number
          updated_at?: string
        }
        Relationships: []
      }
      product_components: {
        Row: {
          component_id: string
          created_at: string
          id: string
          notes: string | null
          product_id: string
          product_variant_id: string | null
          qty_per_unit: number
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          component_id: string
          created_at?: string
          id?: string
          notes?: string | null
          product_id: string
          product_variant_id?: string | null
          qty_per_unit?: number
          variant_id?: string | null
        }
        Update: {
          component_id?: string
          created_at?: string
          id?: string
          notes?: string | null
          product_id?: string
          product_variant_id?: string | null
          qty_per_unit?: number
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_components_component_id_fkey"
            columns: ["component_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_components_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_components_product_variant_id_fkey"
            columns: ["product_variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_components_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      product_optional_costs: {
        Row: {
          cost_per_unit: number
          created_at: string
          id: string
          is_active: boolean
          name: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          cost_per_unit?: number
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          product_id: string
        }
        Update: {
          cost_per_unit?: number
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_optional_costs_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_processes: {
        Row: {
          cost_per_unit: number
          created_at: string
          id: string
          is_active: boolean
          is_required: boolean
          process_id: string
          product_id: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cost_per_unit?: number
          created_at?: string
          id?: string
          is_active?: boolean
          is_required?: boolean
          process_id: string
          product_id: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          cost_per_unit?: number
          created_at?: string
          id?: string
          is_active?: boolean
          is_required?: boolean
          process_id?: string
          product_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_processes_process_id_fkey"
            columns: ["process_id"]
            isOneToOne: false
            referencedRelation: "processes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_processes_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_variants: {
        Row: {
          attributes: NonNullable<Json>
          cost_override: number | null
          created_at: string
          height_cm: number | null
          id: string
          is_active: boolean
          length_cm: number | null
          price_override: number | null
          product_id: string
          sku: string
          unit: string | null
          updated_at: string
          variant_name: string
          weight_g: number | null
          width_cm: number | null
        }
        ComputedFields: never
        Insert: {
          attributes?: NonNullable<Json>
          cost_override?: number | null
          created_at?: string
          height_cm?: number | null
          id?: string
          is_active?: boolean
          length_cm?: number | null
          price_override?: number | null
          product_id: string
          sku: string
          unit?: string | null
          updated_at?: string
          variant_name: string
          weight_g?: number | null
          width_cm?: number | null
        }
        Update: {
          attributes?: NonNullable<Json>
          cost_override?: number | null
          created_at?: string
          height_cm?: number | null
          id?: string
          is_active?: boolean
          length_cm?: number | null
          price_override?: number | null
          product_id?: string
          sku?: string
          unit?: string | null
          updated_at?: string
          variant_name?: string
          weight_g?: number | null
          width_cm?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      production_closing_financial_entries: {
        Row: {
          closing_id: string
          created_at: string
          employee_name: string
          financial_entry_id: string
          id: string
          salary_attributed_value: number | null
          salary_attribution_kind: string | null
        }
        ComputedFields: never
        Insert: {
          closing_id: string
          created_at?: string
          employee_name: string
          financial_entry_id: string
          id?: string
          salary_attributed_value?: number | null
          salary_attribution_kind?: string | null
        }
        Update: {
          closing_id?: string
          created_at?: string
          employee_name?: string
          financial_entry_id?: string
          id?: string
          salary_attributed_value?: number | null
          salary_attribution_kind?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "production_closing_financial_entries_closing_id_fkey"
            columns: ["closing_id"]
            isOneToOne: false
            referencedRelation: "production_closings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_closing_financial_entries_financial_entry_id_fkey"
            columns: ["financial_entry_id"]
            isOneToOne: true
            referencedRelation: "financial_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      production_closing_items: {
        Row: {
          closing_id: string
          employee_name: string
          employee_user_id: string | null
          id: string
          process_id: string | null
          process_name_snapshot: string | null
          total_quantity: number
          total_value: number
        }
        ComputedFields: never
        Insert: {
          closing_id: string
          employee_name: string
          employee_user_id?: string | null
          id?: string
          process_id?: string | null
          process_name_snapshot?: string | null
          total_quantity?: number
          total_value?: number
        }
        Update: {
          closing_id?: string
          employee_name?: string
          employee_user_id?: string | null
          id?: string
          process_id?: string | null
          process_name_snapshot?: string | null
          total_quantity?: number
          total_value?: number
        }
        Relationships: [
          {
            foreignKeyName: "production_closing_items_closing_id_fkey"
            columns: ["closing_id"]
            isOneToOne: false
            referencedRelation: "production_closings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_closing_items_employee_user_id_fkey"
            columns: ["employee_user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_closing_items_process_id_fkey"
            columns: ["process_id"]
            isOneToOne: false
            referencedRelation: "processes"
            referencedColumns: ["id"]
          },
        ]
      }
      production_closing_sources: {
        Row: {
          closing_id: string
          created_at: string
          employee_name: string
          employee_user_id: string | null
          id: string
          process_id: string | null
          process_name_snapshot: string
          quantity: number
          source_date: string
          source_id: string
          source_type: string
          total_value: number
        }
        ComputedFields: never
        Insert: {
          closing_id: string
          created_at?: string
          employee_name: string
          employee_user_id?: string | null
          id?: string
          process_id?: string | null
          process_name_snapshot: string
          quantity?: number
          source_date: string
          source_id: string
          source_type: string
          total_value?: number
        }
        Update: {
          closing_id?: string
          created_at?: string
          employee_name?: string
          employee_user_id?: string | null
          id?: string
          process_id?: string | null
          process_name_snapshot?: string
          quantity?: number
          source_date?: string
          source_id?: string
          source_type?: string
          total_value?: number
        }
        Relationships: [
          {
            foreignKeyName: "production_closing_sources_closing_id_fkey"
            columns: ["closing_id"]
            isOneToOne: false
            referencedRelation: "production_closings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_closing_sources_employee_user_id_fkey"
            columns: ["employee_user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_closing_sources_process_id_fkey"
            columns: ["process_id"]
            isOneToOne: false
            referencedRelation: "processes"
            referencedColumns: ["id"]
          },
        ]
      }
      production_closings: {
        Row: {
          closed_at: string | null
          created_at: string
          end_date: string
          id: string
          notes: string | null
          salary_complemented: boolean
          salary_only: boolean
          start_date: string
          status: string
          total_value: number
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          end_date: string
          id?: string
          notes?: string | null
          salary_complemented?: boolean
          salary_only?: boolean
          start_date: string
          status?: string
          total_value?: number
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          end_date?: string
          id?: string
          notes?: string | null
          salary_complemented?: boolean
          salary_only?: boolean
          start_date?: string
          status?: string
          total_value?: number
        }
        Relationships: []
      }
      production_entries: {
        Row: {
          created_at: string
          date: string
          employee_name: string
          id: string
          notes: string | null
          period: string
          process_id: string
          production_order_id: string
          production_order_item_id: string | null
          quantity: number
          total_value: number | null
          updated_at: string
          value_per_unit: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date?: string
          employee_name: string
          id?: string
          notes?: string | null
          period?: string
          process_id: string
          production_order_id: string
          production_order_item_id?: string | null
          quantity?: number
          total_value?: never
          updated_at?: string
          value_per_unit?: number
        }
        Update: {
          created_at?: string
          date?: string
          employee_name?: string
          id?: string
          notes?: string | null
          period?: string
          process_id?: string
          production_order_id?: string
          production_order_item_id?: string | null
          quantity?: number
          total_value?: never
          updated_at?: string
          value_per_unit?: number
        }
        Relationships: [
          {
            foreignKeyName: "production_entries_process_id_fkey"
            columns: ["process_id"]
            isOneToOne: false
            referencedRelation: "processes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_entries_production_order_id_fkey"
            columns: ["production_order_id"]
            isOneToOne: false
            referencedRelation: "production_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_entries_production_order_item_id_fkey"
            columns: ["production_order_item_id"]
            isOneToOne: false
            referencedRelation: "production_order_items"
            referencedColumns: ["id"]
          },
        ]
      }
      production_fact_consumptions: {
        Row: {
          adjustment_status: string
          component_id: string
          created_at: string
          id: string
          production_fact_id: string
          qty_per_unit_snapshot: number
          quantity_applied: number
          quantity_consumed: number
          unit_snapshot: string | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          adjustment_status?: string
          component_id: string
          created_at?: string
          id?: string
          production_fact_id: string
          qty_per_unit_snapshot: number
          quantity_applied?: number
          quantity_consumed: number
          unit_snapshot?: string | null
          variant_id?: string | null
        }
        Update: {
          adjustment_status?: string
          component_id?: string
          created_at?: string
          id?: string
          production_fact_id?: string
          qty_per_unit_snapshot?: number
          quantity_applied?: number
          quantity_consumed?: number
          unit_snapshot?: string | null
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "production_fact_consumptions_component_id_fkey"
            columns: ["component_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_fact_consumptions_production_fact_id_fkey"
            columns: ["production_fact_id"]
            isOneToOne: false
            referencedRelation: "production_facts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_fact_consumptions_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      production_fact_process_entries: {
        Row: {
          created_at: string
          id: string
          occurred_at: string
          operator_name: string
          operator_user_id: string | null
          process_id: string
          production_fact_id: string
          quantity: number
          total_value: number
          updated_at: string
          value_per_unit_snapshot: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          occurred_at?: string
          operator_name: string
          operator_user_id?: string | null
          process_id: string
          production_fact_id: string
          quantity: number
          total_value?: number
          updated_at?: string
          value_per_unit_snapshot?: number
        }
        Update: {
          created_at?: string
          id?: string
          occurred_at?: string
          operator_name?: string
          operator_user_id?: string | null
          process_id?: string
          production_fact_id?: string
          quantity?: number
          total_value?: number
          updated_at?: string
          value_per_unit_snapshot?: number
        }
        Relationships: [
          {
            foreignKeyName: "production_fact_process_entries_operator_user_id_fkey"
            columns: ["operator_user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_fact_process_entries_process_id_fkey"
            columns: ["process_id"]
            isOneToOne: false
            referencedRelation: "processes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_fact_process_entries_production_fact_id_fkey"
            columns: ["production_fact_id"]
            isOneToOne: false
            referencedRelation: "production_facts"
            referencedColumns: ["id"]
          },
        ]
      }
      production_facts: {
        Row: {
          batch_recipe_id: string | null
          correction_of_id: string | null
          created_at: string
          created_by: string | null
          event_key: string
          id: string
          location: string
          location_id: string | null
          occurred_at: string
          operator_name: string | null
          operator_user_id: string | null
          output_unit_snapshot: string | null
          product_id: string
          production_order_id: string | null
          quantity: number
          reversal_of_id: string | null
          source: string
          status: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          batch_recipe_id?: string | null
          correction_of_id?: string | null
          created_at?: string
          created_by?: string | null
          event_key: string
          id?: string
          location?: string
          location_id?: string | null
          occurred_at?: string
          operator_name?: string | null
          operator_user_id?: string | null
          output_unit_snapshot?: string | null
          product_id: string
          production_order_id?: string | null
          quantity: number
          reversal_of_id?: string | null
          source?: string
          status?: string
          variant_id?: string | null
        }
        Update: {
          batch_recipe_id?: string | null
          correction_of_id?: string | null
          created_at?: string
          created_by?: string | null
          event_key?: string
          id?: string
          location?: string
          location_id?: string | null
          occurred_at?: string
          operator_name?: string | null
          operator_user_id?: string | null
          output_unit_snapshot?: string | null
          product_id?: string
          production_order_id?: string | null
          quantity?: number
          reversal_of_id?: string | null
          source?: string
          status?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "production_facts_batch_recipe_id_fkey"
            columns: ["batch_recipe_id"]
            isOneToOne: false
            referencedRelation: "product_batch_recipes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_facts_correction_of_id_fkey"
            columns: ["correction_of_id"]
            isOneToOne: false
            referencedRelation: "production_facts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_facts_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_facts_operator_user_id_fkey"
            columns: ["operator_user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_facts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_facts_production_order_id_fkey"
            columns: ["production_order_id"]
            isOneToOne: false
            referencedRelation: "production_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_facts_reversal_of_id_fkey"
            columns: ["reversal_of_id"]
            isOneToOne: false
            referencedRelation: "production_facts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_facts_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      production_logs: {
        Row: {
          created_at: string
          date: string
          employee_name: string
          id: string
          notes: string | null
          order_id: string | null
          period: string
          process: string
          product_id: string | null
          quantity: number
          updated_at: string
          warnings: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          date?: string
          employee_name: string
          id?: string
          notes?: string | null
          order_id?: string | null
          period?: string
          process: string
          product_id?: string | null
          quantity?: number
          updated_at?: string
          warnings?: string | null
        }
        Update: {
          created_at?: string
          date?: string
          employee_name?: string
          id?: string
          notes?: string | null
          order_id?: string | null
          period?: string
          process?: string
          product_id?: string | null
          quantity?: number
          updated_at?: string
          warnings?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "production_logs_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_logs_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      production_order_demands: {
        Row: {
          created_at: string
          demand_quantity_snapshot: number
          id: string
          order_id: string
          order_reference_snapshot: string | null
          product_id: string
          production_order_id: string
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          demand_quantity_snapshot: number
          id?: string
          order_id: string
          order_reference_snapshot?: string | null
          product_id: string
          production_order_id: string
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          demand_quantity_snapshot?: number
          id?: string
          order_id?: string
          order_reference_snapshot?: string | null
          product_id?: string
          production_order_id?: string
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "production_order_demands_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_order_demands_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_order_demands_production_order_id_fkey"
            columns: ["production_order_id"]
            isOneToOne: false
            referencedRelation: "production_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_order_demands_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      production_order_items: {
        Row: {
          created_at: string
          id: string
          planned_quantity: number
          produced_quantity: number
          product_id: string
          production_order_id: string
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          planned_quantity: number
          produced_quantity?: number
          product_id: string
          production_order_id: string
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          planned_quantity?: number
          produced_quantity?: number
          product_id?: string
          production_order_id?: string
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "production_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_order_items_production_order_id_fkey"
            columns: ["production_order_id"]
            isOneToOne: false
            referencedRelation: "production_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_order_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      production_order_processes: {
        Row: {
          created_at: string
          id: string
          is_required: boolean
          process_id: string
          production_order_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_required?: boolean
          process_id: string
          production_order_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_required?: boolean
          process_id?: string
          production_order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_order_processes_process_id_fkey"
            columns: ["process_id"]
            isOneToOne: false
            referencedRelation: "processes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_order_processes_production_order_id_fkey"
            columns: ["production_order_id"]
            isOneToOne: false
            referencedRelation: "production_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      production_orders: {
        Row: {
          batch_code: string | null
          completed_at: string | null
          consolidated_quantity: number
          created_at: string
          id: string
          internal_production_number: string | null
          notes: string | null
          order_number: string | null
          physical_flow_mode: string
          product_id: string | null
          scheduled_date: string | null
          source_order_id: string | null
          status: string
          target_quantity: number
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          batch_code?: string | null
          completed_at?: string | null
          consolidated_quantity?: number
          created_at?: string
          id?: string
          internal_production_number?: string | null
          notes?: string | null
          order_number?: string | null
          physical_flow_mode?: string
          product_id?: string | null
          scheduled_date?: string | null
          source_order_id?: string | null
          status?: string
          target_quantity?: number
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          batch_code?: string | null
          completed_at?: string | null
          consolidated_quantity?: number
          created_at?: string
          id?: string
          internal_production_number?: string | null
          notes?: string | null
          order_number?: string | null
          physical_flow_mode?: string
          product_id?: string | null
          scheduled_date?: string | null
          source_order_id?: string | null
          status?: string
          target_quantity?: number
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "production_orders_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_orders_source_order_id_fkey"
            columns: ["source_order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_orders_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      production_salary_assessments: {
        Row: {
          closing_id: string
          competence_start: string
          complements: NonNullable<Json>
          confirmed_at: string
          confirmed_by: string
          plan: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          closing_id: string
          competence_start: string
          complements?: NonNullable<Json>
          confirmed_at?: string
          confirmed_by: string
          plan: NonNullable<Json>
        }
        Update: {
          closing_id?: string
          competence_start?: string
          complements?: NonNullable<Json>
          confirmed_at?: string
          confirmed_by?: string
          plan?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "production_salary_assessments_closing_id_fkey"
            columns: ["closing_id"]
            isOneToOne: true
            referencedRelation: "production_closings"
            referencedColumns: ["id"]
          },
        ]
      }
      production_salary_card_allocations: {
        Row: {
          amount: number
          created_at: string
          created_by: string
          id: string
          reason: string
          reversal_reason: string | null
          reversed_at: string | null
          reversed_by: string | null
          source_entry_id: string
          source_kind: string
          source_use_date: string
          target_entry_id: string
          target_gross: number
        }
        ComputedFields: never
        Insert: {
          amount: number
          created_at?: string
          created_by: string
          id: string
          reason: string
          reversal_reason?: string | null
          reversed_at?: string | null
          reversed_by?: string | null
          source_entry_id: string
          source_kind?: string
          source_use_date: string
          target_entry_id: string
          target_gross: number
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string
          id?: string
          reason?: string
          reversal_reason?: string | null
          reversed_at?: string | null
          reversed_by?: string | null
          source_entry_id?: string
          source_kind?: string
          source_use_date?: string
          target_entry_id?: string
          target_gross?: number
        }
        Relationships: [
          {
            foreignKeyName: "production_salary_card_allocations_source_entry_id_fkey"
            columns: ["source_entry_id"]
            isOneToOne: false
            referencedRelation: "financial_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_salary_card_allocations_target_entry_id_fkey"
            columns: ["target_entry_id"]
            isOneToOne: false
            referencedRelation: "financial_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      production_salary_contact_links: {
        Row: {
          contact_id: string
          created_at: string
          employee_user_id: string
        }
        ComputedFields: never
        Insert: {
          contact_id: string
          created_at?: string
          employee_user_id: string
        }
        Update: {
          contact_id?: string
          created_at?: string
          employee_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "production_salary_contact_links_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: true
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "production_salary_contact_links_employee_user_id_fkey"
            columns: ["employee_user_id"]
            isOneToOne: true
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          attributes: Json | null
          category: string | null
          cost: number | null
          cover_image_url: string | null
          created_at: string
          deleted_at: string | null
          description: string | null
          expiry_days: number | null
          family_id: string | null
          height_cm: number | null
          id: string
          is_active: boolean
          is_intermediate: boolean
          is_manufactured: boolean
          is_purchased: boolean
          length_cm: number | null
          media_urls: Json | null
          min_stock: number | null
          name: string
          price: number | null
          sku: string
          unit: string | null
          updated_at: string
          variation_mode: string
          weight_g: number | null
          width_cm: number | null
        }
        ComputedFields: never
        Insert: {
          attributes?: Json | null
          category?: string | null
          cost?: number | null
          cover_image_url?: string | null
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          expiry_days?: number | null
          family_id?: string | null
          height_cm?: number | null
          id?: string
          is_active?: boolean
          is_intermediate?: boolean
          is_manufactured?: boolean
          is_purchased?: boolean
          length_cm?: number | null
          media_urls?: Json | null
          min_stock?: number | null
          name: string
          price?: number | null
          sku: string
          unit?: string | null
          updated_at?: string
          variation_mode?: string
          weight_g?: number | null
          width_cm?: number | null
        }
        Update: {
          attributes?: Json | null
          category?: string | null
          cost?: number | null
          cover_image_url?: string | null
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          expiry_days?: number | null
          family_id?: string | null
          height_cm?: number | null
          id?: string
          is_active?: boolean
          is_intermediate?: boolean
          is_manufactured?: boolean
          is_purchased?: boolean
          length_cm?: number | null
          media_urls?: Json | null
          min_stock?: number | null
          name?: string
          price?: number | null
          sku?: string
          unit?: string | null
          updated_at?: string
          variation_mode?: string
          weight_g?: number | null
          width_cm?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "products_family_id_fkey"
            columns: ["family_id"]
            isOneToOne: false
            referencedRelation: "product_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_documents: {
        Row: {
          access_key: string | null
          created_at: string
          document_date: string | null
          document_number: string | null
          document_series: string | null
          document_type: string
          extracted_data: Json | null
          extraction_status: string
          file_name: string
          file_size: number | null
          id: string
          issuer_document: string | null
          mime_type: string | null
          notes: string | null
          purchase_order_id: string
          purchase_receipt_id: string | null
          source: string
          storage_bucket: string
          storage_path: string
          uploaded_by: string | null
        }
        ComputedFields: never
        Insert: {
          access_key?: string | null
          created_at?: string
          document_date?: string | null
          document_number?: string | null
          document_series?: string | null
          document_type?: string
          extracted_data?: Json | null
          extraction_status?: string
          file_name: string
          file_size?: number | null
          id?: string
          issuer_document?: string | null
          mime_type?: string | null
          notes?: string | null
          purchase_order_id: string
          purchase_receipt_id?: string | null
          source?: string
          storage_bucket?: string
          storage_path: string
          uploaded_by?: string | null
        }
        Update: {
          access_key?: string | null
          created_at?: string
          document_date?: string | null
          document_number?: string | null
          document_series?: string | null
          document_type?: string
          extracted_data?: Json | null
          extraction_status?: string
          file_name?: string
          file_size?: number | null
          id?: string
          issuer_document?: string | null
          mime_type?: string | null
          notes?: string | null
          purchase_order_id?: string
          purchase_receipt_id?: string | null
          source?: string
          storage_bucket?: string
          storage_path?: string
          uploaded_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_documents_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_documents_purchase_receipt_id_fkey"
            columns: ["purchase_receipt_id"]
            isOneToOne: false
            referencedRelation: "purchase_receipts"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_final_closure_items: {
        Row: {
          not_delivered_qty: number
          ordered_qty: number
          purchase_order_id: string
          purchase_order_item_id: string
          received_qty: number
          unit_price: number
        }
        ComputedFields: never
        Insert: {
          not_delivered_qty: number
          ordered_qty: number
          purchase_order_id: string
          purchase_order_item_id: string
          received_qty: number
          unit_price: number
        }
        Update: {
          not_delivered_qty?: number
          ordered_qty?: number
          purchase_order_id?: string
          purchase_order_item_id?: string
          received_qty?: number
          unit_price?: number
        }
        Relationships: [
          {
            foreignKeyName: "purchase_final_closure_items_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_final_closures"
            referencedColumns: ["purchase_order_id"]
          },
          {
            foreignKeyName: "purchase_final_closure_items_purchase_order_item_id_fkey"
            columns: ["purchase_order_item_id"]
            isOneToOne: true
            referencedRelation: "purchase_order_items"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_final_closures: {
        Row: {
          created_at: string
          created_by: string | null
          effective_amount: number
          purchase_order_id: string
          reason: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          effective_amount: number
          purchase_order_id: string
          reason: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          effective_amount?: number
          purchase_order_id?: string
          reason?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_final_closures_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: true
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_order_items: {
        Row: {
          conversion_factor: number
          created_at: string
          id: string
          ordered_purchase_qty: number
          planning_context: Json | null
          planning_source: string | null
          presentation_snapshot: NonNullable<Json>
          product_id: string
          purchase_order_id: string
          purchase_presentation_id: string | null
          purchase_unit_label: string
          stock_unit_label: string
          unit_price: number | null
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          conversion_factor: number
          created_at?: string
          id?: string
          ordered_purchase_qty: number
          planning_context?: Json | null
          planning_source?: string | null
          presentation_snapshot: NonNullable<Json>
          product_id: string
          purchase_order_id: string
          purchase_presentation_id?: string | null
          purchase_unit_label: string
          stock_unit_label: string
          unit_price?: number | null
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          conversion_factor?: number
          created_at?: string
          id?: string
          ordered_purchase_qty?: number
          planning_context?: Json | null
          planning_source?: string | null
          presentation_snapshot?: NonNullable<Json>
          product_id?: string
          purchase_order_id?: string
          purchase_presentation_id?: string | null
          purchase_unit_label?: string
          stock_unit_label?: string
          unit_price?: number | null
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_purchase_presentation_id_fkey"
            columns: ["purchase_presentation_id"]
            isOneToOne: false
            referencedRelation: "purchase_presentations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_order_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_orders: {
        Row: {
          billed_at: string | null
          billing_status: string
          created_at: string
          expected_at: string | null
          freight_amount: number
          id: string
          internal_purchase_number: string | null
          notes: string | null
          ordered_at: string | null
          status: string
          supplier_contact_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          billed_at?: string | null
          billing_status?: string
          created_at?: string
          expected_at?: string | null
          freight_amount?: number
          id?: string
          internal_purchase_number?: string | null
          notes?: string | null
          ordered_at?: string | null
          status?: string
          supplier_contact_id: string
          updated_at?: string
        }
        Update: {
          billed_at?: string | null
          billing_status?: string
          created_at?: string
          expected_at?: string | null
          freight_amount?: number
          id?: string
          internal_purchase_number?: string | null
          notes?: string | null
          ordered_at?: string | null
          status?: string
          supplier_contact_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_orders_supplier_contact_id_fkey"
            columns: ["supplier_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_presentations: {
        Row: {
          conversion_factor: number
          created_at: string
          id: string
          expense_only: boolean
          is_active: boolean
          is_approximate: boolean
          name: string
          notes: string | null
          product_id: string
          purchase_unit_label: string
          stock_unit_label: string
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          conversion_factor: number
          created_at?: string
          id?: string
          expense_only?: boolean
          is_active?: boolean
          is_approximate?: boolean
          name: string
          notes?: string | null
          product_id: string
          purchase_unit_label: string
          stock_unit_label: string
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          conversion_factor?: number
          created_at?: string
          id?: string
          expense_only?: boolean
          is_active?: boolean
          is_approximate?: boolean
          name?: string
          notes?: string | null
          product_id?: string
          purchase_unit_label?: string
          stock_unit_label?: string
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_presentations_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_presentations_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_receipt_items: {
        Row: {
          created_at: string
          id: string
          operational_received_qty: number
          purchase_order_item_id: string
          purchase_receipt_id: string
          received_purchase_qty: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          operational_received_qty: number
          purchase_order_item_id: string
          purchase_receipt_id: string
          received_purchase_qty: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          operational_received_qty?: number
          purchase_order_item_id?: string
          purchase_receipt_id?: string
          received_purchase_qty?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_receipt_items_purchase_order_item_id_fkey"
            columns: ["purchase_order_item_id"]
            isOneToOne: false
            referencedRelation: "purchase_order_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_receipt_items_purchase_receipt_id_fkey"
            columns: ["purchase_receipt_id"]
            isOneToOne: false
            referencedRelation: "purchase_receipts"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_receipts: {
        Row: {
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          id: string
          notes: string | null
          purchase_order_id: string
          received_at: string | null
          status: string
          storage_location_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          id?: string
          notes?: string | null
          purchase_order_id: string
          received_at?: string | null
          status?: string
          storage_location_id: string
          updated_at?: string
        }
        Update: {
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string
          id?: string
          notes?: string | null
          purchase_order_id?: string
          received_at?: string | null
          status?: string
          storage_location_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "purchase_receipts_purchase_order_id_fkey"
            columns: ["purchase_order_id"]
            isOneToOne: false
            referencedRelation: "purchase_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_receipts_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: false
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
        ]
      }
      purchase_replenishment_policies: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          is_preferred: boolean
          lead_time_days: number
          notes: string | null
          product_id: string
          safety_days: number
          supplier_contact_id: string
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          is_preferred?: boolean
          lead_time_days?: number
          notes?: string | null
          product_id: string
          safety_days?: number
          supplier_contact_id: string
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          is_preferred?: boolean
          lead_time_days?: number
          notes?: string | null
          product_id?: string
          safety_days?: number
          supplier_contact_id?: string
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "purchase_replenishment_policies_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_replenishment_policies_supplier_contact_id_fkey"
            columns: ["supplier_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "purchase_replenishment_policies_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      routine_blocks: {
        Row: {
          actual_end: string | null
          actual_start: string | null
          alert_offset_minutes: number
          assigned_user_id: string | null
          block_type: string
          checklist: NonNullable<Json>
          completion_criterion: string | null
          created_at: string
          date: string
          destination_path: string | null
          duration_minutes: number
          focus: string | null
          generated_by_id: string | null
          generated_by_type: string | null
          generated_instance_id: string | null
          id: string
          is_active: boolean
          module_key: string | null
          mt_id: string | null
          node_id: string | null
          notes: string | null
          planned_end: string | null
          planned_start: string | null
          recurrence: string | null
          recurrence_parent_id: string | null
          recurrence_series_id: string | null
          snooze_until: string | null
          source_id: string | null
          source_type: string | null
          status: string
          task_id: string | null
          template_id: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          actual_end?: string | null
          actual_start?: string | null
          alert_offset_minutes?: number
          assigned_user_id?: string | null
          block_type?: string
          checklist?: NonNullable<Json>
          completion_criterion?: string | null
          created_at?: string
          date?: string
          destination_path?: string | null
          duration_minutes?: number
          focus?: string | null
          generated_by_id?: string | null
          generated_by_type?: string | null
          generated_instance_id?: string | null
          id?: string
          is_active?: boolean
          module_key?: string | null
          mt_id?: string | null
          node_id?: string | null
          notes?: string | null
          planned_end?: string | null
          planned_start?: string | null
          recurrence?: string | null
          recurrence_parent_id?: string | null
          recurrence_series_id?: string | null
          snooze_until?: string | null
          source_id?: string | null
          source_type?: string | null
          status?: string
          task_id?: string | null
          template_id?: string | null
          title: string
        }
        Update: {
          actual_end?: string | null
          actual_start?: string | null
          alert_offset_minutes?: number
          assigned_user_id?: string | null
          block_type?: string
          checklist?: NonNullable<Json>
          completion_criterion?: string | null
          created_at?: string
          date?: string
          destination_path?: string | null
          duration_minutes?: number
          focus?: string | null
          generated_by_id?: string | null
          generated_by_type?: string | null
          generated_instance_id?: string | null
          id?: string
          is_active?: boolean
          module_key?: string | null
          mt_id?: string | null
          node_id?: string | null
          notes?: string | null
          planned_end?: string | null
          planned_start?: string | null
          recurrence?: string | null
          recurrence_parent_id?: string | null
          recurrence_series_id?: string | null
          snooze_until?: string | null
          source_id?: string | null
          source_type?: string | null
          status?: string
          task_id?: string | null
          template_id?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "routine_blocks_assigned_user_id_fkey"
            columns: ["assigned_user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "routine_blocks_mt_id_fkey"
            columns: ["mt_id"]
            isOneToOne: false
            referencedRelation: "routine_mts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "routine_blocks_node_id_fkey"
            columns: ["node_id"]
            isOneToOne: false
            referencedRelation: "nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "routine_blocks_recurrence_parent_id_fkey"
            columns: ["recurrence_parent_id"]
            isOneToOne: false
            referencedRelation: "routine_blocks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "routine_blocks_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "routine_blocks_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "routine_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      routine_mts: {
        Row: {
          area: string
          blocks: NonNullable<Json>
          color: string | null
          created_at: string
          description: string | null
          icon: string | null
          id: string
          is_active: boolean
          is_default: boolean
          name: string
          order_index: number
          priority_modules: string[]
          target_role: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          area: string
          blocks?: NonNullable<Json>
          color?: string | null
          created_at?: string
          description?: string | null
          icon?: string | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          name: string
          order_index?: number
          priority_modules?: string[]
          target_role?: string | null
          updated_at?: string
        }
        Update: {
          area?: string
          blocks?: NonNullable<Json>
          color?: string | null
          created_at?: string
          description?: string | null
          icon?: string | null
          id?: string
          is_active?: boolean
          is_default?: boolean
          name?: string
          order_index?: number
          priority_modules?: string[]
          target_role?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      routine_prefs: {
        Row: {
          breaks: Json | null
          capacity_targets: Json | null
          created_at: string
          default_template_id: string | null
          id: string
          updated_at: string
          work_hours_end: string
          work_hours_start: string
        }
        ComputedFields: never
        Insert: {
          breaks?: Json | null
          capacity_targets?: Json | null
          created_at?: string
          default_template_id?: string | null
          id?: string
          updated_at?: string
          work_hours_end?: string
          work_hours_start?: string
        }
        Update: {
          breaks?: Json | null
          capacity_targets?: Json | null
          created_at?: string
          default_template_id?: string | null
          id?: string
          updated_at?: string
          work_hours_end?: string
          work_hours_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "routine_prefs_default_template_id_fkey"
            columns: ["default_template_id"]
            isOneToOne: false
            referencedRelation: "routine_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      routine_stats: {
        Row: {
          atendimento_min: number
          context_switches: number
          created_at: string
          date: string
          deep_work_min: number
          done_min: number
          id: string
          planned_min: number
        }
        ComputedFields: never
        Insert: {
          atendimento_min?: number
          context_switches?: number
          created_at?: string
          date: string
          deep_work_min?: number
          done_min?: number
          id?: string
          planned_min?: number
        }
        Update: {
          atendimento_min?: number
          context_switches?: number
          created_at?: string
          date?: string
          deep_work_min?: number
          done_min?: number
          id?: string
          planned_min?: number
        }
        Relationships: []
      }
      routine_templates: {
        Row: {
          block_type: string
          created_at: string
          duration_minutes: number
          focus: string | null
          id: string
          is_active: boolean
          node_id: string | null
          order_index: number
          start_time: string | null
          title: string
        }
        ComputedFields: never
        Insert: {
          block_type?: string
          created_at?: string
          duration_minutes?: number
          focus?: string | null
          id?: string
          is_active?: boolean
          node_id?: string | null
          order_index?: number
          start_time?: string | null
          title: string
        }
        Update: {
          block_type?: string
          created_at?: string
          duration_minutes?: number
          focus?: string | null
          id?: string
          is_active?: boolean
          node_id?: string | null
          order_index?: number
          start_time?: string | null
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "routine_templates_node_id_fkey"
            columns: ["node_id"]
            isOneToOne: false
            referencedRelation: "nodes"
            referencedColumns: ["id"]
          },
        ]
      }
      seasonal_days: {
        Row: {
          auto_task_templates: Json | null
          auto_tasks: boolean
          color: string
          created_at: string
          day: number | null
          end_day: number | null
          end_month: number | null
          id: string
          importance: number
          is_active: boolean
          month: number | null
          name: string
          notes: string | null
          nth_occurrence: number | null
          prep_days: number
          recurrence_type: string
          reminders: Json | null
          updated_at: string
          weekday: number | null
        }
        ComputedFields: never
        Insert: {
          auto_task_templates?: Json | null
          auto_tasks?: boolean
          color?: string
          created_at?: string
          day?: number | null
          end_day?: number | null
          end_month?: number | null
          id?: string
          importance?: number
          is_active?: boolean
          month?: number | null
          name: string
          notes?: string | null
          nth_occurrence?: number | null
          prep_days?: number
          recurrence_type?: string
          reminders?: Json | null
          updated_at?: string
          weekday?: number | null
        }
        Update: {
          auto_task_templates?: Json | null
          auto_tasks?: boolean
          color?: string
          created_at?: string
          day?: number | null
          end_day?: number | null
          end_month?: number | null
          id?: string
          importance?: number
          is_active?: boolean
          month?: number | null
          name?: string
          notes?: string | null
          nth_occurrence?: number | null
          prep_days?: number
          recurrence_type?: string
          reminders?: Json | null
          updated_at?: string
          weekday?: number | null
        }
        Relationships: []
      }
      service_ai_logs: {
        Row: {
          ai_suggested_response: string | null
          approved_response: string | null
          conversation_id: string | null
          conversation_result: string | null
          created_at: string
          id: string
          intent_detected: string | null
          interaction_type: string | null
          message_id: string | null
          platform_id: string | null
        }
        ComputedFields: never
        Insert: {
          ai_suggested_response?: string | null
          approved_response?: string | null
          conversation_id?: string | null
          conversation_result?: string | null
          created_at?: string
          id?: string
          intent_detected?: string | null
          interaction_type?: string | null
          message_id?: string | null
          platform_id?: string | null
        }
        Update: {
          ai_suggested_response?: string | null
          approved_response?: string | null
          conversation_id?: string | null
          conversation_result?: string | null
          created_at?: string
          id?: string
          intent_detected?: string | null
          interaction_type?: string | null
          message_id?: string | null
          platform_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_ai_logs_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "service_conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_ai_logs_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "service_messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_ai_logs_platform_id_fkey"
            columns: ["platform_id"]
            isOneToOne: false
            referencedRelation: "digital_platforms"
            referencedColumns: ["id"]
          },
        ]
      }
      service_conversations: {
        Row: {
          assigned_to: string | null
          attendance_state: string | null
          auto_reply_enabled: boolean
          channel: string
          contact_avatar_url: string | null
          contact_handle: string | null
          contact_id: string | null
          contact_name: string | null
          created_at: string
          funnel_stage: string
          id: string
          last_inbound_at: string | null
          last_message_at: string
          last_message_preview: string | null
          last_outbound_at: string | null
          needs_reply: boolean
          platform_id: string | null
          resolved_at: string | null
          return_at: string | null
          sales_channels: Json | null
          status: string
          unread_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          assigned_to?: string | null
          attendance_state?: string | null
          auto_reply_enabled?: boolean
          channel?: string
          contact_avatar_url?: string | null
          contact_handle?: string | null
          contact_id?: string | null
          contact_name?: string | null
          created_at?: string
          funnel_stage?: string
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string
          last_message_preview?: string | null
          last_outbound_at?: string | null
          needs_reply?: boolean
          platform_id?: string | null
          resolved_at?: string | null
          return_at?: string | null
          sales_channels?: Json | null
          status?: string
          unread_count?: number
          updated_at?: string
        }
        Update: {
          assigned_to?: string | null
          attendance_state?: string | null
          auto_reply_enabled?: boolean
          channel?: string
          contact_avatar_url?: string | null
          contact_handle?: string | null
          contact_id?: string | null
          contact_name?: string | null
          created_at?: string
          funnel_stage?: string
          id?: string
          last_inbound_at?: string | null
          last_message_at?: string
          last_message_preview?: string | null
          last_outbound_at?: string | null
          needs_reply?: boolean
          platform_id?: string | null
          resolved_at?: string | null
          return_at?: string | null
          sales_channels?: Json | null
          status?: string
          unread_count?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "service_conversations_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "service_conversations_platform_id_fkey"
            columns: ["platform_id"]
            isOneToOne: false
            referencedRelation: "digital_platforms"
            referencedColumns: ["id"]
          },
        ]
      }
      service_messages: {
        Row: {
          ai_approved: boolean | null
          content: string
          conversation_id: string
          created_at: string
          delivery_status: string | null
          direction: string | null
          error_code: string | null
          external_message_id: string | null
          id: string
          intent_detected: string | null
          is_ai_suggested: boolean
          logged_to_history: boolean
          media_caption: string | null
          media_filename: string | null
          media_mime_type: string | null
          media_url: string | null
          message_type: string
          provider_instance_ref: string | null
          provider_name: string | null
          provider_timestamp: string | null
          sender: string
          source: string | null
        }
        ComputedFields: never
        Insert: {
          ai_approved?: boolean | null
          content: string
          conversation_id: string
          created_at?: string
          delivery_status?: string | null
          direction?: string | null
          error_code?: string | null
          external_message_id?: string | null
          id?: string
          intent_detected?: string | null
          is_ai_suggested?: boolean
          logged_to_history?: boolean
          media_caption?: string | null
          media_filename?: string | null
          media_mime_type?: string | null
          media_url?: string | null
          message_type?: string
          provider_instance_ref?: string | null
          provider_name?: string | null
          provider_timestamp?: string | null
          sender?: string
          source?: string | null
        }
        Update: {
          ai_approved?: boolean | null
          content?: string
          conversation_id?: string
          created_at?: string
          delivery_status?: string | null
          direction?: string | null
          error_code?: string | null
          external_message_id?: string | null
          id?: string
          intent_detected?: string | null
          is_ai_suggested?: boolean
          logged_to_history?: boolean
          media_caption?: string | null
          media_filename?: string | null
          media_mime_type?: string | null
          media_url?: string | null
          message_type?: string
          provider_instance_ref?: string | null
          provider_name?: string | null
          provider_timestamp?: string | null
          sender?: string
          source?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "service_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "service_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      sheet_cells: {
        Row: {
          cell_type: string
          col_index: number
          created_at: string
          format: Json | null
          formula: string | null
          id: string
          row_index: number
          sheet_id: string
          tab_id: string | null
          updated_at: string
          value: string | null
        }
        ComputedFields: never
        Insert: {
          cell_type?: string
          col_index: number
          created_at?: string
          format?: Json | null
          formula?: string | null
          id?: string
          row_index: number
          sheet_id: string
          tab_id?: string | null
          updated_at?: string
          value?: string | null
        }
        Update: {
          cell_type?: string
          col_index?: number
          created_at?: string
          format?: Json | null
          formula?: string | null
          id?: string
          row_index?: number
          sheet_id?: string
          tab_id?: string | null
          updated_at?: string
          value?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "sheet_cells_sheet_id_fkey"
            columns: ["sheet_id"]
            isOneToOne: false
            referencedRelation: "sheets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheet_cells_tab_id_fkey"
            columns: ["tab_id"]
            isOneToOne: false
            referencedRelation: "sheet_tabs"
            referencedColumns: ["id"]
          },
        ]
      }
      sheet_tabs: {
        Row: {
          col_widths: Json | null
          created_at: string
          frozen_cols: number
          frozen_rows: number
          id: string
          order_index: number
          row_heights: Json | null
          sheet_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          col_widths?: Json | null
          created_at?: string
          frozen_cols?: number
          frozen_rows?: number
          id?: string
          order_index?: number
          row_heights?: Json | null
          sheet_id: string
          title?: string
          updated_at?: string
        }
        Update: {
          col_widths?: Json | null
          created_at?: string
          frozen_cols?: number
          frozen_rows?: number
          id?: string
          order_index?: number
          row_heights?: Json | null
          sheet_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sheet_tabs_sheet_id_fkey"
            columns: ["sheet_id"]
            isOneToOne: false
            referencedRelation: "sheets"
            referencedColumns: ["id"]
          },
        ]
      }
      sheets: {
        Row: {
          col_widths: Json | null
          created_at: string
          deleted_at: string | null
          frozen_cols: number
          frozen_rows: number
          id: string
          node_id: string | null
          row_heights: Json | null
          task_id: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          col_widths?: Json | null
          created_at?: string
          deleted_at?: string | null
          frozen_cols?: number
          frozen_rows?: number
          id?: string
          node_id?: string | null
          row_heights?: Json | null
          task_id?: string | null
          title?: string
          updated_at?: string
        }
        Update: {
          col_widths?: Json | null
          created_at?: string
          deleted_at?: string | null
          frozen_cols?: number
          frozen_rows?: number
          id?: string
          node_id?: string | null
          row_heights?: Json | null
          task_id?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "sheets_node_id_fkey"
            columns: ["node_id"]
            isOneToOne: false
            referencedRelation: "nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "sheets_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      shopee_adao_f12_discovery_state: {
        Row: {
          channel_account_id: string
          checkpoint: Json | null
          generation: number
          lease_expires_at: string | null
          lease_id: string | null
          phase: string
          shop_id: number
          staged_complete: boolean
          staged_pages: Json | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel_account_id: string
          checkpoint?: Json | null
          generation?: number
          lease_expires_at?: string | null
          lease_id?: string | null
          phase?: string
          shop_id?: number
          staged_complete?: boolean
          staged_pages?: Json | null
          updated_at?: string
        }
        Update: {
          channel_account_id?: string
          checkpoint?: Json | null
          generation?: number
          lease_expires_at?: string | null
          lease_id?: string | null
          phase?: string
          shop_id?: number
          staged_complete?: boolean
          staged_pages?: Json | null
          updated_at?: string
        }
        Relationships: []
      }
      shopee_cycle_observations: {
        Row: {
          channel_account_id: string
          content_digest: string
          id: string
          lease_id: string
          official_request_id: string
          order_sn: string
          payload_hash: string
          policy_revision: number
          raw_id: string
          recorded_at: string
          request_started_at: string
          response_received_at: string
          shop_id: number
        }
        ComputedFields: never
        Insert: {
          channel_account_id: string
          content_digest: string
          id?: string
          lease_id: string
          official_request_id: string
          order_sn: string
          payload_hash: string
          policy_revision: number
          raw_id: string
          recorded_at?: string
          request_started_at: string
          response_received_at: string
          shop_id: number
        }
        Update: {
          channel_account_id?: string
          content_digest?: string
          id?: string
          lease_id?: string
          official_request_id?: string
          order_sn?: string
          payload_hash?: string
          policy_revision?: number
          raw_id?: string
          recorded_at?: string
          request_started_at?: string
          response_received_at?: string
          shop_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "shopee_cycle_observations_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shopee_cycle_observations_raw_id_fkey"
            columns: ["raw_id"]
            isOneToOne: false
            referencedRelation: "marketplace_raw_snapshots"
            referencedColumns: ["id"]
          },
        ]
      }
      shopee_cycle_orders: {
        Row: {
          channel_account_id: string
          confirmation_missing_attempt: string | null
          confirmation_missing_effect: string | null
          confirmation_missing_evidence: string | null
          d11_external_recovered_at: string | null
          d11_external_recovery_raw_id: string | null
          d11_next_check_at: string | null
          d11_no_progress_count: number
          d11_probe_last_at: string | null
          d11_probe_lease_id: string | null
          d11_probe_raw_id: string | null
          d11_progress_hash: string | null
          d11_progress_reason: string | null
          last_checked_at: string
          last_code: string
          order_sn: string
          recovered_at: string | null
          recovered_from: string | null
          recovery_lease: string | null
          state: string
        }
        ComputedFields: never
        Insert: {
          channel_account_id: string
          confirmation_missing_attempt?: string | null
          confirmation_missing_effect?: string | null
          confirmation_missing_evidence?: string | null
          d11_external_recovered_at?: string | null
          d11_external_recovery_raw_id?: string | null
          d11_next_check_at?: string | null
          d11_no_progress_count?: number
          d11_probe_last_at?: string | null
          d11_probe_lease_id?: string | null
          d11_probe_raw_id?: string | null
          d11_progress_hash?: string | null
          d11_progress_reason?: string | null
          last_checked_at?: string
          last_code?: string
          order_sn: string
          recovered_at?: string | null
          recovered_from?: string | null
          recovery_lease?: string | null
          state?: string
        }
        Update: {
          channel_account_id?: string
          confirmation_missing_attempt?: string | null
          confirmation_missing_effect?: string | null
          confirmation_missing_evidence?: string | null
          d11_external_recovered_at?: string | null
          d11_external_recovery_raw_id?: string | null
          d11_next_check_at?: string | null
          d11_no_progress_count?: number
          d11_probe_last_at?: string | null
          d11_probe_lease_id?: string | null
          d11_probe_raw_id?: string | null
          d11_progress_hash?: string | null
          d11_progress_reason?: string | null
          last_checked_at?: string
          last_code?: string
          order_sn?: string
          recovered_at?: string | null
          recovered_from?: string | null
          recovery_lease?: string | null
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopee_cycle_orders_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      shopee_cycle_policy_revisions: {
        Row: {
          authorized_at: string | null
          authorized_by: string | null
          capabilities: NonNullable<Json>
          channel_account_id: string
          document_type: string | null
          enabled: boolean
          environment: string
          evidence_ref: string | null
          expires_at: string | null
          fiscal_mode: string | null
          history_cutoff: number
          max_actions_per_cycle: number
          page_size: number
          partner_id: number
          paused: boolean
          request_id: string | null
          revision: number
          shipping_evidence_ref: string | null
          shipping_mode: string | null
          shop_id: number
          work_budget_ms: number
        }
        ComputedFields: never
        Insert: {
          authorized_at?: string | null
          authorized_by?: string | null
          capabilities?: NonNullable<Json>
          channel_account_id: string
          document_type?: string | null
          enabled?: boolean
          environment: string
          evidence_ref?: string | null
          expires_at?: string | null
          fiscal_mode?: string | null
          history_cutoff: number
          max_actions_per_cycle?: number
          page_size?: number
          partner_id: number
          paused?: boolean
          request_id?: string | null
          revision: number
          shipping_evidence_ref?: string | null
          shipping_mode?: string | null
          shop_id: number
          work_budget_ms?: number
        }
        Update: {
          authorized_at?: string | null
          authorized_by?: string | null
          capabilities?: NonNullable<Json>
          channel_account_id?: string
          document_type?: string | null
          enabled?: boolean
          environment?: string
          evidence_ref?: string | null
          expires_at?: string | null
          fiscal_mode?: string | null
          history_cutoff?: number
          max_actions_per_cycle?: number
          page_size?: number
          partner_id?: number
          paused?: boolean
          request_id?: string | null
          revision?: number
          shipping_evidence_ref?: string | null
          shipping_mode?: string | null
          shop_id?: number
          work_budget_ms?: number
        }
        Relationships: [
          {
            foreignKeyName: "shopee_cycle_policy_revisions_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      shopee_cycle_state: {
        Row: {
          candidate_order_sn: string | null
          channel_account_id: string
          cursor: string | null
          d11_next_discovery: boolean
          halted_code: string | null
          lease_expires_at: string | null
          lease_id: string | null
          lease_policy_revision: number | null
          time_from: number
          time_to: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          candidate_order_sn?: string | null
          channel_account_id: string
          cursor?: string | null
          d11_next_discovery?: boolean
          halted_code?: string | null
          lease_expires_at?: string | null
          lease_id?: string | null
          lease_policy_revision?: number | null
          time_from: number
          time_to: number
          updated_at?: string
        }
        Update: {
          candidate_order_sn?: string | null
          channel_account_id?: string
          cursor?: string | null
          d11_next_discovery?: boolean
          halted_code?: string | null
          lease_expires_at?: string | null
          lease_id?: string | null
          lease_policy_revision?: number | null
          time_from?: number
          time_to?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopee_cycle_state_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: true
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      shopee_logistics_read_state: {
        Row: {
          channel_account_id: string
          observed_at: string
          order_sn: string
          reason: string | null
          state: string
        }
        ComputedFields: never
        Insert: {
          channel_account_id: string
          observed_at?: string
          order_sn: string
          reason?: string | null
          state: string
        }
        Update: {
          channel_account_id?: string
          observed_at?: string
          order_sn?: string
          reason?: string | null
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopee_logistics_read_state_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      shopee_oauth_account_grants: {
        Row: {
          auth_user_id: string
          channel_account_id: string
          created_at: string
          granted_by_auth_user_id: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          channel_account_id: string
          created_at?: string
          granted_by_auth_user_id: string
        }
        Update: {
          auth_user_id?: string
          channel_account_id?: string
          created_at?: string
          granted_by_auth_user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopee_oauth_account_grants_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      shopee_oauth_connections: {
        Row: {
          access_token_ciphertext: string
          access_token_expires_at: string | null
          authorization_expires_at: string | null
          channel_account_id: string
          created_at: string
          environment: string
          id: string
          last_authenticated_at: string
          last_refreshed_at: string | null
          main_account_id: number | null
          merchant_id: number | null
          partner_id: number
          refresh_token_ciphertext: string
          refresh_token_expires_at: string | null
          region: string | null
          shop_id: number | null
          shop_name: string | null
          shop_status: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          access_token_ciphertext: string
          access_token_expires_at?: string | null
          authorization_expires_at?: string | null
          channel_account_id: string
          created_at?: string
          environment: string
          id?: string
          last_authenticated_at?: string
          last_refreshed_at?: string | null
          main_account_id?: number | null
          merchant_id?: number | null
          partner_id: number
          refresh_token_ciphertext: string
          refresh_token_expires_at?: string | null
          region?: string | null
          shop_id?: number | null
          shop_name?: string | null
          shop_status?: string | null
          updated_at?: string
        }
        Update: {
          access_token_ciphertext?: string
          access_token_expires_at?: string | null
          authorization_expires_at?: string | null
          channel_account_id?: string
          created_at?: string
          environment?: string
          id?: string
          last_authenticated_at?: string
          last_refreshed_at?: string | null
          main_account_id?: number | null
          merchant_id?: number | null
          partner_id?: number
          refresh_token_ciphertext?: string
          refresh_token_expires_at?: string | null
          region?: string | null
          shop_id?: number | null
          shop_name?: string | null
          shop_status?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopee_oauth_connections_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      shopee_oauth_handoffs: {
        Row: {
          auth_user_id: string
          channel_account_id: string
          consumed_at: string | null
          created_at: string
          environment: string
          expires_at: string
          partner_id: number
          ticket_hash: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          channel_account_id: string
          consumed_at?: string | null
          created_at?: string
          environment?: string
          expires_at: string
          partner_id: number
          ticket_hash: string
        }
        Update: {
          auth_user_id?: string
          channel_account_id?: string
          consumed_at?: string | null
          created_at?: string
          environment?: string
          expires_at?: string
          partner_id?: number
          ticket_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopee_oauth_handoffs_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      shopee_oauth_shop_authorizations: {
        Row: {
          authorized_by_auth_user_id: string
          channel_account_id: string
          created_at: string
          environment: string
          is_enabled: boolean
          partner_id: number
          shop_id: number
        }
        ComputedFields: never
        Insert: {
          authorized_by_auth_user_id: string
          channel_account_id: string
          created_at?: string
          environment?: string
          is_enabled?: boolean
          partner_id: number
          shop_id: number
        }
        Update: {
          authorized_by_auth_user_id?: string
          channel_account_id?: string
          created_at?: string
          environment?: string
          is_enabled?: boolean
          partner_id?: number
          shop_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "shopee_oauth_shop_authorizations_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: true
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      shopee_oauth_states: {
        Row: {
          channel_account_id: string
          created_at: string
          environment: string
          expires_at: string
          id: string
          state_hash: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          channel_account_id: string
          created_at?: string
          environment: string
          expires_at: string
          id?: string
          state_hash: string
          used_at?: string | null
        }
        Update: {
          channel_account_id?: string
          created_at?: string
          environment?: string
          expires_at?: string
          id?: string
          state_hash?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shopee_oauth_states_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      shopee_oauth_universal_state_bindings: {
        Row: {
          auth_user_id: string
          channel_account_id: string
          created_at: string
          partner_id: number
          shop_id: number
          state_hash: string
        }
        ComputedFields: never
        Insert: {
          auth_user_id: string
          channel_account_id: string
          created_at?: string
          partner_id: number
          shop_id: number
          state_hash: string
        }
        Update: {
          auth_user_id?: string
          channel_account_id?: string
          created_at?: string
          partner_id?: number
          shop_id?: number
          state_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopee_oauth_universal_state_bindings_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shopee_oauth_universal_state_bindings_state_hash_fkey"
            columns: ["state_hash"]
            isOneToOne: true
            referencedRelation: "shopee_oauth_states"
            referencedColumns: ["state_hash"]
          },
        ]
      }
      shopee_review_login_attempts: {
        Row: {
          attempt_key: string
          id: string
          occurred_at: string
          outcome: string
        }
        ComputedFields: never
        Insert: {
          attempt_key: string
          id?: string
          occurred_at?: string
          outcome?: string
        }
        Update: {
          attempt_key?: string
          id?: string
          occurred_at?: string
          outcome?: string
        }
        Relationships: []
      }
      shopee_review_portal_control: {
        Row: {
          enabled: boolean
          expires_at: string | null
          id: boolean
          session_version: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          expires_at?: string | null
          id?: boolean
          session_version?: number
          updated_at?: string
        }
        Update: {
          enabled?: boolean
          expires_at?: string | null
          id?: boolean
          session_version?: number
          updated_at?: string
        }
        Relationships: []
      }
      shopee_review_sessions: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          revoked_at: string | null
          session_version: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at: string
          id?: string
          revoked_at?: string | null
          session_version: number
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          revoked_at?: string | null
          session_version?: number
        }
        Relationships: []
      }
      shopee_shipping_arrangement_attempts: {
        Row: {
          attempt_sequence: number
          channel_account_id: string
          claimed_at: string
          d11_evidence: string | null
          d11_lease_id: string | null
          d11_observation_id: string | null
          d11_policy_revision: number | null
          d11_shopee_error_code: string | null
          id: string
          operation: string
          order_id: string
          order_sn: string
          outcome_source: string | null
          package_number: string
          request_hash: string
          resolved_at: string | null
          shop_id: number
          state: string
        }
        ComputedFields: never
        Insert: {
          attempt_sequence?: number
          channel_account_id: string
          claimed_at?: string
          d11_evidence?: string | null
          d11_lease_id?: string | null
          d11_observation_id?: string | null
          d11_policy_revision?: number | null
          d11_shopee_error_code?: string | null
          id?: string
          operation?: string
          order_id: string
          order_sn: string
          outcome_source?: string | null
          package_number: string
          request_hash: string
          resolved_at?: string | null
          shop_id: number
          state?: string
        }
        Update: {
          attempt_sequence?: number
          channel_account_id?: string
          claimed_at?: string
          d11_evidence?: string | null
          d11_lease_id?: string | null
          d11_observation_id?: string | null
          d11_policy_revision?: number | null
          d11_shopee_error_code?: string | null
          id?: string
          operation?: string
          order_id?: string
          order_sn?: string
          outcome_source?: string | null
          package_number?: string
          request_hash?: string
          resolved_at?: string | null
          shop_id?: number
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "d11_arrangement_observation_fk"
            columns: [
              "d11_observation_id",
              "channel_account_id",
              "d11_lease_id",
              "d11_policy_revision",
              "shop_id",
              "order_sn",
            ]
            isOneToOne: false
            referencedRelation: "shopee_cycle_observations"
            referencedColumns: [
              "id",
              "channel_account_id",
              "lease_id",
              "policy_revision",
              "shop_id",
              "order_sn",
            ]
          },
          {
            foreignKeyName: "shopee_shipping_arrangement_attempts_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shopee_shipping_arrangement_attempts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      shopee_shipping_arrangement_recovery_approvals: {
        Row: {
          api_error_code: string
          consumed: boolean
          consumed_at: string | null
          created_at: string
          enabled: boolean
          original_attempt_id: string
        }
        ComputedFields: never
        Insert: {
          api_error_code: string
          consumed?: boolean
          consumed_at?: string | null
          created_at?: string
          enabled?: boolean
          original_attempt_id: string
        }
        Update: {
          api_error_code?: string
          consumed?: boolean
          consumed_at?: string | null
          created_at?: string
          enabled?: boolean
          original_attempt_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shopee_shipping_arrangement_recovery_a_original_attempt_id_fkey"
            columns: ["original_attempt_id"]
            isOneToOne: true
            referencedRelation: "shopee_shipping_arrangement_attempts"
            referencedColumns: ["id"]
          },
        ]
      }
      shopee_shipping_document_attempts: {
        Row: {
          channel_account_id: string
          claimed_at: string
          d11_evidence: string | null
          d11_lease_id: string | null
          d11_observation_id: string | null
          d11_policy_revision: number | null
          document_type: string
          id: string
          operation: string
          order_id: string
          order_sn: string
          outcome_source: string | null
          package_number: string
          request_hash: string
          resolved_at: string | null
          shop_id: number
          state: string
        }
        ComputedFields: never
        Insert: {
          channel_account_id: string
          claimed_at?: string
          d11_evidence?: string | null
          d11_lease_id?: string | null
          d11_observation_id?: string | null
          d11_policy_revision?: number | null
          document_type: string
          id?: string
          operation?: string
          order_id: string
          order_sn: string
          outcome_source?: string | null
          package_number: string
          request_hash: string
          resolved_at?: string | null
          shop_id: number
          state?: string
        }
        Update: {
          channel_account_id?: string
          claimed_at?: string
          d11_evidence?: string | null
          d11_lease_id?: string | null
          d11_observation_id?: string | null
          d11_policy_revision?: number | null
          document_type?: string
          id?: string
          operation?: string
          order_id?: string
          order_sn?: string
          outcome_source?: string | null
          package_number?: string
          request_hash?: string
          resolved_at?: string | null
          shop_id?: number
          state?: string
        }
        Relationships: [
          {
            foreignKeyName: "d11_document_observation_fk"
            columns: [
              "d11_observation_id",
              "channel_account_id",
              "d11_lease_id",
              "d11_policy_revision",
              "shop_id",
              "order_sn",
            ]
            isOneToOne: false
            referencedRelation: "shopee_cycle_observations"
            referencedColumns: [
              "id",
              "channel_account_id",
              "lease_id",
              "policy_revision",
              "shop_id",
              "order_sn",
            ]
          },
          {
            foreignKeyName: "shopee_shipping_document_attempts_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shopee_shipping_document_attempts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      storage_locations: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          name: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          name?: string
        }
        Relationships: []
      }
      supplier_catalog_items: {
        Row: {
          brand: string | null
          created_at: string
          declared_content_qty: number | null
          declared_content_unit: string | null
          id: string
          is_active: boolean
          normalized_name: string | null
          notes: string | null
          original_description: string
          presentation_label: string | null
          product_id: string | null
          purchase_presentation_id: string | null
          purchase_unit_label: string | null
          status: string
          supplier_code: string | null
          supplier_contact_id: string
          supplier_document_id: string | null
          supply_group_id: string | null
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          created_at?: string
          declared_content_qty?: number | null
          declared_content_unit?: string | null
          id?: string
          is_active?: boolean
          normalized_name?: string | null
          notes?: string | null
          original_description: string
          presentation_label?: string | null
          product_id?: string | null
          purchase_presentation_id?: string | null
          purchase_unit_label?: string | null
          status?: string
          supplier_code?: string | null
          supplier_contact_id: string
          supplier_document_id?: string | null
          supply_group_id?: string | null
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          brand?: string | null
          created_at?: string
          declared_content_qty?: number | null
          declared_content_unit?: string | null
          id?: string
          is_active?: boolean
          normalized_name?: string | null
          notes?: string | null
          original_description?: string
          presentation_label?: string | null
          product_id?: string | null
          purchase_presentation_id?: string | null
          purchase_unit_label?: string | null
          status?: string
          supplier_code?: string | null
          supplier_contact_id?: string
          supplier_document_id?: string | null
          supply_group_id?: string | null
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "supplier_catalog_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_items_purchase_presentation_id_fkey"
            columns: ["purchase_presentation_id"]
            isOneToOne: false
            referencedRelation: "purchase_presentations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_items_supplier_contact_id_fkey"
            columns: ["supplier_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_items_supplier_document_id_fkey"
            columns: ["supplier_document_id"]
            isOneToOne: false
            referencedRelation: "supplier_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_items_supply_group_id_fkey"
            columns: ["supply_group_id"]
            isOneToOne: false
            referencedRelation: "supply_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_catalog_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_delivery_schedules: {
        Row: {
          created_at: string
          cutoff_days_before: number
          cutoff_time: string
          id: string
          is_active: boolean
          notes: string | null
          supplier_contact_id: string
          timezone: string
          updated_at: string
          weekday: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          cutoff_days_before?: number
          cutoff_time?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          supplier_contact_id: string
          timezone?: string
          updated_at?: string
          weekday: number
        }
        Update: {
          created_at?: string
          cutoff_days_before?: number
          cutoff_time?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          supplier_contact_id?: string
          timezone?: string
          updated_at?: string
          weekday?: number
        }
        Relationships: [
          {
            foreignKeyName: "supplier_delivery_schedules_supplier_contact_id_fkey"
            columns: ["supplier_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_documents: {
        Row: {
          created_at: string
          document_date: string | null
          document_type: string
          extracted_data: Json | null
          extraction_status: string
          file_name: string
          file_size: number | null
          id: string
          mime_type: string | null
          notes: string | null
          source: string
          storage_bucket: string
          storage_path: string
          supersedes_document_id: string | null
          supplier_contact_id: string
          updated_at: string
          uploaded_by: string | null
          valid_until: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          document_date?: string | null
          document_type?: string
          extracted_data?: Json | null
          extraction_status?: string
          file_name: string
          file_size?: number | null
          id?: string
          mime_type?: string | null
          notes?: string | null
          source?: string
          storage_bucket?: string
          storage_path: string
          supersedes_document_id?: string | null
          supplier_contact_id: string
          updated_at?: string
          uploaded_by?: string | null
          valid_until?: string | null
        }
        Update: {
          created_at?: string
          document_date?: string | null
          document_type?: string
          extracted_data?: Json | null
          extraction_status?: string
          file_name?: string
          file_size?: number | null
          id?: string
          mime_type?: string | null
          notes?: string | null
          source?: string
          storage_bucket?: string
          storage_path?: string
          supersedes_document_id?: string | null
          supplier_contact_id?: string
          updated_at?: string
          uploaded_by?: string | null
          valid_until?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "supplier_documents_supersedes_document_id_fkey"
            columns: ["supersedes_document_id"]
            isOneToOne: false
            referencedRelation: "supplier_documents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supplier_documents_supplier_contact_id_fkey"
            columns: ["supplier_contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      supplier_procurement_profiles: {
        Row: {
          created_at: string
          discard_reason: string | null
          freight_terms: string | null
          general_min_order_amount: number | null
          last_contact_at: string | null
          lifecycle_status: string
          next_action_at: string | null
          next_action_text: string | null
          notes: string | null
          source: string | null
          supplier_contact_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          discard_reason?: string | null
          freight_terms?: string | null
          general_min_order_amount?: number | null
          last_contact_at?: string | null
          lifecycle_status?: string
          next_action_at?: string | null
          next_action_text?: string | null
          notes?: string | null
          source?: string | null
          supplier_contact_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          discard_reason?: string | null
          freight_terms?: string | null
          general_min_order_amount?: number | null
          last_contact_at?: string | null
          lifecycle_status?: string
          next_action_at?: string | null
          next_action_text?: string | null
          notes?: string | null
          source?: string | null
          supplier_contact_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "supplier_procurement_profiles_supplier_contact_id_fkey"
            columns: ["supplier_contact_id"]
            isOneToOne: true
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
        ]
      }
      supply_group_product_links: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          notes: string | null
          product_id: string
          supply_group_id: string
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          product_id: string
          supply_group_id: string
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          notes?: string | null
          product_id?: string
          supply_group_id?: string
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "supply_group_product_links_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supply_group_product_links_supply_group_id_fkey"
            columns: ["supply_group_id"]
            isOneToOne: false
            referencedRelation: "supply_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "supply_group_product_links_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      supply_groups: {
        Row: {
          comparison_unit: string | null
          created_at: string
          id: string
          is_active: boolean
          name: string
          notes: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          comparison_unit?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          updated_at?: string
        }
        Update: {
          comparison_unit?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      task_merge_history: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          merged_data: NonNullable<Json>
          merged_task_ids: string[]
          target_task_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string
          id?: string
          merged_data: NonNullable<Json>
          merged_task_ids: string[]
          target_task_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          merged_data?: NonNullable<Json>
          merged_task_ids?: string[]
          target_task_id?: string
        }
        Relationships: []
      }
      tasks: {
        Row: {
          active_time_entry_id: string | null
          assigned_to: string | null
          checklist: Json | null
          contact_id: string | null
          created_at: string
          deleted_at: string | null
          dependency_id: string | null
          description: string | null
          due_date: string | null
          id: string
          media_urls: Json | null
          node_id: string
          on_hold: boolean
          on_hold_channel: string | null
          on_hold_created_at: string | null
          on_hold_deadline: string | null
          on_hold_note: string | null
          on_hold_who: string | null
          order_index: number
          progress: number
          scheduled_date: string | null
          scheduled_time: string | null
          source: string | null
          status: string
          title: string
          updated_at: string
          use_checklist_progress: boolean | null
        }
        ComputedFields: never
        Insert: {
          active_time_entry_id?: string | null
          assigned_to?: string | null
          checklist?: Json | null
          contact_id?: string | null
          created_at?: string
          deleted_at?: string | null
          dependency_id?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          media_urls?: Json | null
          node_id: string
          on_hold?: boolean
          on_hold_channel?: string | null
          on_hold_created_at?: string | null
          on_hold_deadline?: string | null
          on_hold_note?: string | null
          on_hold_who?: string | null
          order_index?: number
          progress?: number
          scheduled_date?: string | null
          scheduled_time?: string | null
          source?: string | null
          status?: string
          title: string
          updated_at?: string
          use_checklist_progress?: boolean | null
        }
        Update: {
          active_time_entry_id?: string | null
          assigned_to?: string | null
          checklist?: Json | null
          contact_id?: string | null
          created_at?: string
          deleted_at?: string | null
          dependency_id?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          media_urls?: Json | null
          node_id?: string
          on_hold?: boolean
          on_hold_channel?: string | null
          on_hold_created_at?: string | null
          on_hold_deadline?: string | null
          on_hold_note?: string | null
          on_hold_who?: string | null
          order_index?: number
          progress?: number
          scheduled_date?: string | null
          scheduled_time?: string | null
          source?: string | null
          status?: string
          title?: string
          updated_at?: string
          use_checklist_progress?: boolean | null
        }
        Relationships: [
          {
            foreignKeyName: "tasks_assigned_to_fkey"
            columns: ["assigned_to"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_contact_id_fkey"
            columns: ["contact_id"]
            isOneToOne: false
            referencedRelation: "contacts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_dependency_id_fkey"
            columns: ["dependency_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tasks_node_id_fkey"
            columns: ["node_id"]
            isOneToOne: false
            referencedRelation: "nodes"
            referencedColumns: ["id"]
          },
        ]
      }
      time_entries: {
        Row: {
          created_at: string
          duration_seconds: number | null
          ended_at: string | null
          entry_type: string
          id: string
          node_id: string | null
          notes: string | null
          started_at: string
          task_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          duration_seconds?: number | null
          ended_at?: string | null
          entry_type?: string
          id?: string
          node_id?: string | null
          notes?: string | null
          started_at: string
          task_id: string
        }
        Update: {
          created_at?: string
          duration_seconds?: number | null
          ended_at?: string | null
          entry_type?: string
          id?: string
          node_id?: string | null
          notes?: string | null
          started_at?: string
          task_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "time_entries_node_id_fkey"
            columns: ["node_id"]
            isOneToOne: false
            referencedRelation: "nodes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "time_entries_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      timer_state: {
        Row: {
          id: string
          last_update: string
          remaining_seconds: number
          status: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          last_update?: string
          remaining_seconds?: number
          status?: string
        }
        Update: {
          id?: string
          last_update?: string
          remaining_seconds?: number
          status?: string
        }
        Relationships: []
      }
      trufa_pack_sealed_events: {
        Row: {
          actor_id: string
          created_at: string
          direction: string
          event_key: string
          id: string
          packs: number
          packs_after: number
          packs_before: number
          reference_id: string
          storage_location_id: string
          units_after: number
          units_before: number
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          direction: string
          event_key: string
          id?: string
          packs: number
          packs_after: number
          packs_before: number
          reference_id: string
          storage_location_id: string
          units_after: number
          units_before: number
          variant_id: string
        }
        Update: {
          actor_id?: string
          created_at?: string
          direction?: string
          event_key?: string
          id?: string
          packs?: number
          packs_after?: number
          packs_before?: number
          reference_id?: string
          storage_location_id?: string
          units_after?: number
          units_before?: number
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trufa_pack_sealed_events_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: false
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trufa_pack_sealed_events_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      trufa_pack_sealed_stock: {
        Row: {
          packs: number
          storage_location_id: string
          updated_at: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          packs?: number
          storage_location_id: string
          updated_at?: string
          variant_id: string
        }
        Update: {
          packs?: number
          storage_location_id?: string
          updated_at?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "trufa_pack_sealed_stock_storage_location_id_fkey"
            columns: ["storage_location_id"]
            isOneToOne: false
            referencedRelation: "storage_locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trufa_pack_sealed_stock_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_integrations: {
        Row: {
          connection_status: string
          created_at: string
          id: string
          instance_reference: string
          is_enabled: boolean
          last_checked_at: string | null
          last_error: string | null
          last_webhook_at: string | null
          provider: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          connection_status?: string
          created_at?: string
          id?: string
          instance_reference: string
          is_enabled?: boolean
          last_checked_at?: string | null
          last_error?: string | null
          last_webhook_at?: string | null
          provider: string
          updated_at?: string
        }
        Update: {
          connection_status?: string
          created_at?: string
          id?: string
          instance_reference?: string
          is_enabled?: boolean
          last_checked_at?: string | null
          last_error?: string | null
          last_webhook_at?: string | null
          provider?: string
          updated_at?: string
        }
        Relationships: []
      }
      wizard_steps: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          label: string
          module_route: string | null
          order_index: number
          step_key: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          label: string
          module_route?: string | null
          order_index?: number
          step_key: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          label?: string
          module_route?: string | null
          order_index?: number
          step_key?: string
        }
        Relationships: []
      }
      workflow_plans: {
        Row: {
          completed_at: string | null
          created_at: string
          current_task_id: string | null
          focus_queue_ids: string[]
          id: string
          priority_task_ids: string[]
          selected_task_ids: string[]
          updated_at: string
          user_id: string | null
          week_start: string
        }
        ComputedFields: never
        Insert: {
          completed_at?: string | null
          created_at?: string
          current_task_id?: string | null
          focus_queue_ids?: string[]
          id?: string
          priority_task_ids?: string[]
          selected_task_ids?: string[]
          updated_at?: string
          user_id?: string | null
          week_start: string
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          current_task_id?: string | null
          focus_queue_ids?: string[]
          id?: string
          priority_task_ids?: string[]
          selected_task_ids?: string[]
          updated_at?: string
          user_id?: string | null
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "workflow_plans_current_task_id_fkey"
            columns: ["current_task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workflow_plans_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      accept_shopee_push_shadow_event: {
        Args: {
          p_delivery: number
          p_key: string
          p_order: string
          p_partner: number
          p_shop: number
          p_status: string
          p_update: number
        }
        Returns: Json
      }
      ack_shopee_adao_f12_discovery: {
        Args: {
          p_channel_account_id: string
          p_generation: number
          p_lease_id: string
        }
        Returns: Json
      }
      acquire_shopee_adao_f12_discovery: {
        Args: { p_channel_account_id: string }
        Returns: Json
      }
      acquire_shopee_cycle: {
        Args: { p_channel_account_id: string }
        Returns: Json
      }
      acquire_shopee_d11_preflight: {
        Args: { p_account: string }
        Returns: Json
      }
      acquire_shopee_engine_preflight: {
        Args: { p_account: string }
        Returns: Json
      }
      acquire_shopee_engine_recovering: {
        Args: { p_account: string }
        Returns: Json
      }
      admin_replace_user_module_grants: {
        Args: {
          p_actor_auth_user_id: string
          p_module_keys: string[]
          p_target_auth_user_id: string
        }
        Returns: string[]
      }
      admit_shopee_cycle_policy: {
        Args: { p_action: string; p_channel_account_id: string }
        Returns: Json
      }
      amendoim_convert_physical_stock: {
        Args: {
          p_confirmed: boolean
          p_direction: string
          p_event_key: string
          p_location_id: string
          p_sacks: number
        }
        Returns: Json
      }
      amendoim_move_sealed_internal: {
        Args: {
          p_delta: number
          p_event_key: string
          p_location_id: string
          p_notes: string
          p_ref_id: string
          p_ref_type: string
        }
        Returns: undefined
      }
      append_shopee_cycle_policy_revision: {
        Args: {
          p_account: string
          p_config: Json
          p_evidence: string
          p_expected_revision: number
          p_operation: string
          p_request: string
        }
        Returns: Json
      }
      apply_order_stock_event: {
        Args: { p_event: string; p_order_id: string }
        Returns: Json
      }
      apply_product_catalog_import: {
        Args: { p_products?: Json; p_variants?: Json }
        Returns: Json
      }
      apply_salary_card_allocation: {
        Args: {
          p_amount: number
          p_id: string
          p_reason: string
          p_source: string
          p_target: string
        }
        Returns: Json
      }
      approve_campaign: {
        Args: { _campaign_id: string }
        Returns: {
          approved_at: string | null
          approved_by: string | null
          authenticated_identity_id: string
          completed_at: string | null
          completed_by: string | null
          created_at: string
          id: string
          idea_id: string
          metric_name: string
          metric_unit: string
          objective: string
          owner_user_id: string
          status: string
          success_definition: string
          title: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "campaign_applications"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      assert_operational_incident_manager: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      assert_physical_identity: {
        Args: { p_context: string; p_product_id: string; p_variant_id: string }
        Returns: undefined
      }
      assert_procurement_supplier_contact: {
        Args: { p_context: string; p_supplier_contact_id: string }
        Returns: undefined
      }
      assert_production_closing_manager: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      attach_production_fact_process: {
        Args: {
          p_operator_name?: string
          p_operator_user_id?: string
          p_process_id: string
          p_production_fact_id: string
        }
        Returns: Json
      }
      begin_shopee_engine_transition: {
        Args: {
          p_account: string
          p_evidence: string
          p_expected_generation: number
          p_request: string
        }
        Returns: Json
      }
      cancel_duplicate_received_purchase: {
        Args: {
          p_canonical_id: string
          p_duplicate_id: string
          p_reason: string
        }
        Returns: Json
      }
      cancel_purchase_with_financial_entries: {
        Args: { p_purchase_order_id: string; p_reason?: string }
        Returns: Json
      }
      check_shopee_cycle_policy_lease: {
        Args: {
          p_action: string
          p_channel_account_id: string
          p_lease_id: string
          p_revision: number
        }
        Returns: boolean
      }
      check_shopee_engine_scope: {
        Args: {
          p_account: string
          p_generation: number
          p_mode: string
          p_partner: number
          p_shop: number
        }
        Returns: boolean
      }
      chocolate_move_sealed_internal: {
        Args: {
          p_delta: number
          p_event_key: string
          p_location_id: string
          p_notes: string
          p_ref_id: string
          p_ref_type: string
          p_variant_id: string
        }
        Returns: undefined
      }
      claim_shopee_cycle_effect: {
        Args: {
          p_action: string
          p_channel_account_id: string
          p_lease_id: string
          p_observation_id: string
          p_order_sn: string
          p_package_number: string
          p_request_hash: string
          p_revision: number
          p_shop_id: number
        }
        Returns: Json
      }
      claim_shopee_engine_consent: { Args: { p_hash: string }; Returns: Json }
      claim_shopee_engine_effect: {
        Args: {
          p_account: string
          p_action: string
          p_generation: number
          p_hash: string
          p_lease: string
          p_observation: string
          p_order: string
          p_package: string
          p_partner: number
          p_revision: number
          p_shop: number
        }
        Returns: Json
      }
      claim_shopee_engine_refresh: {
        Args: {
          p_account: string
          p_before: string
          p_generation: number
          p_lease: string
          p_partner: number
          p_revision: number
          p_shop: number
        }
        Returns: Json
      }
      claim_shopee_shipping_arrangement: {
        Args: {
          p_channel_account_id: string
          p_order_sn: string
          p_package_number: string
          p_request_hash: string
          p_shop_id: number
        }
        Returns: Json
      }
      claim_shopee_shipping_document: {
        Args: {
          p_channel_account_id: string
          p_document_type: string
          p_order_sn: string
          p_package_number: string
          p_request_hash: string
          p_shop_id: number
        }
        Returns: Json
      }
      commit_shopee_d11_intake: {
        Args: {
          p_account: string
          p_lease: string
          p_observation: string
          p_projection: Json
          p_revision: number
        }
        Returns: Json
      }
      complement_salary_only_closing: {
        Args: {
          p_closing_id: string
          p_due_date: string
          p_expected?: Json
          p_request_id: string
        }
        Returns: Json
      }
      complete_campaign: {
        Args: { _campaign_id: string }
        Returns: {
          approved_at: string | null
          approved_by: string | null
          authenticated_identity_id: string
          completed_at: string | null
          completed_by: string | null
          created_at: string
          id: string
          idea_id: string
          metric_name: string
          metric_unit: string
          objective: string
          owner_user_id: string
          status: string
          success_definition: string
          title: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "campaign_applications"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      complete_production_order: {
        Args: { p_finished_location?: string; p_production_order_id: string }
        Returns: Json
      }
      complete_production_order_legacy: {
        Args: { p_finished_location?: string; p_production_order_id: string }
        Returns: Json
      }
      complete_shopee_review_login_attempt: {
        Args: { p_attempt_id: string; p_outcome: string }
        Returns: undefined
      }
      confirm_campaign_execution: {
        Args: { _execution_id: string }
        Returns: {
          campaign_id: string
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string
          created_by: string
          id: string
          planned_at: string | null
          status: string
          title: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "campaign_executions"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      confirm_production_closing: {
        Args: { p_closing_id: string; p_due_date: string }
        Returns: Json
      }
      confirm_purchase_order: {
        Args: { p_purchase_order_id: string }
        Returns: Json
      }
      confirm_purchase_receipt: {
        Args: { p_receipt_id: string }
        Returns: Json
      }
      confirm_purchase_receipt_unguarded_01b: {
        Args: { p_receipt_id: string }
        Returns: Json
      }
      confirm_purchase_with_financial_entries: {
        Args: { p_installments: Json; p_purchase_order_id: string }
        Returns: Json
      }
      consume_shopee_oauth_handoff: {
        Args: { p_ticket_hash: string }
        Returns: {
          auth_user_id: string
          channel_account_id: string
          partner_id: number
          shop_id: number
        }[]
      }
      consume_shopee_review_login_attempt: {
        Args: {
          p_attempt_key: string
          p_max_attempts: number
          p_window_seconds: number
        }
        Returns: Json
      }
      convert_biscuit_closed_box_stock: {
        Args: {
          p_boxes: number
          p_confirmed: boolean
          p_direction: string
          p_event_key: string
          p_location: string
          p_packages: number
          p_unit_variant_id: string
        }
        Returns: Json
      }
      correct_production_fact: {
        Args: {
          p_occurred_at: string
          p_production_fact_id: string
          p_quantity: number
          p_reason: string
        }
        Returns: Json
      }
      create_economic_prediction_reconciliation: {
        Args: {
          p_comparison_snapshot: Json
          p_financial_entry_id: string
          p_financial_snapshot: Json
          p_marketplace_settlement_id: string
          p_notes?: string
          p_observed_snapshot: Json
          p_order_id: string
          p_pending_snapshot: Json
          p_prediction_snapshot_id: string
          p_status: string
        }
        Returns: string
      }
      create_production_closing: {
        Args: { p_end_date: string; p_notes?: string; p_start_date: string }
        Returns: Json
      }
      create_shopee_api_order: {
        Args: { p_items: Json; p_order: Json }
        Returns: Json
      }
      create_shopee_universal_oauth_state: {
        Args: {
          p_auth_user_id: string
          p_channel_account_id: string
          p_expires_at: string
          p_partner_id: number
          p_shop_id: number
          p_state_hash: string
        }
        Returns: boolean
      }
      create_unified_sale: {
        Args: { p_items: Json; p_order: Json }
        Returns: Json
      }
      create_unified_sale_unguarded_01b: {
        Args: { p_items: Json; p_order: Json }
        Returns: Json
      }
      crm_acknowledge_simple_confirmation: {
        Args: { p_conversation: string; p_message: string }
        Returns: string
      }
      crm_private_document_activate_contact: {
        Args: {
          p_actor: string
          p_contact: string
          p_conversation: string
          p_instance: string
          p_sender: string
          p_session: string
        }
        Returns: boolean
      }
      crm_private_document_bind_inbound: {
        Args: {
          p_contact: string
          p_conversation: string
          p_external: string
          p_instance: string
          p_media: string
          p_message: string
          p_mime: string
          p_provider_receipt: string
          p_receipt: string
        }
        Returns: boolean
      }
      crm_private_document_commit_upload: {
        Args: {
          p_asset: string
          p_bytes: number
          p_key: string
          p_mime: string
          p_receipt: string
          p_recovery: boolean
          p_sha: string
        }
        Returns: string
      }
      crm_private_document_finish: {
        Args: {
          p_asset: string
          p_bytes: number
          p_key: string
          p_mime: string
          p_receipt: string
          p_sha: string
        }
        Returns: string
      }
      crm_private_document_finish_inbound: {
        Args: {
          p_asset: string
          p_bytes: number
          p_key: string
          p_mime: string
          p_receipt: string
          p_sha: string
        }
        Returns: string
      }
      crm_private_document_inbound_current: {
        Args: { p_receipt: string }
        Returns: boolean
      }
      crm_private_document_manage_contact_access: {
        Args: {
          p_action: string
          p_actor: string
          p_contact: string
          p_conversation: string
          p_instance: string
          p_session: string
        }
        Returns: Json
      }
      crm_private_document_protected_sender: {
        Args: { p_instance: string; p_sender: string }
        Returns: boolean
      }
      crm_private_document_receipt: {
        Args: { p_receipt: string }
        Returns: Json
      }
      crm_private_document_reconcile: {
        Args: { p_asset: string; p_key: string }
        Returns: undefined
      }
      crm_private_document_record_upload_intent: {
        Args: {
          p_asset: string
          p_bytes: number
          p_key: string
          p_mime: string
          p_receipt: string
          p_sha: string
        }
        Returns: boolean
      }
      crm_private_document_recover_prelink: {
        Args: {
          p_external: string
          p_instance: string
          p_media: string
          p_mime: string
          p_sender: string
        }
        Returns: string
      }
      crm_private_document_recovery_intent: {
        Args: { p_receipt: string }
        Returns: Json
      }
      crm_private_document_reserve: {
        Args: { p_receipt: string }
        Returns: Json
      }
      crm_private_document_resolve: {
        Args: {
          p_actor: string
          p_asset: string
          p_purpose: string
          p_session: string
        }
        Returns: {
          bytes: number
          mime: string
          object_key: string
          sha256_hex: string
        }[]
      }
      crm_private_document_resolve_scope: {
        Args: {
          p_actor: string
          p_asset?: string
          p_contact: string
          p_conversation: string
          p_message: string
          p_session: string
        }
        Returns: string
      }
      crm_private_document_stage_prelink: {
        Args: {
          p_contact: string
          p_conversation: string
          p_external: string
          p_instance: string
          p_media: string
          p_message: string
          p_mime: string
          p_receipt: string
          p_sender: string
        }
        Returns: boolean
      }
      current_app_user_id: { Args: Record<PropertyKey, never>; Returns: string }
      current_app_user_role: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      delete_production_closing: {
        Args: { p_closing_id: string }
        Returns: Json
      }
      ensure_amendoim_production_material: {
        Args: {
          p_ref_type?: string
          p_reference_id: string
          p_required_g: number
        }
        Returns: number
      }
      ensure_chocolate_production_material: {
        Args: {
          p_ref_type?: string
          p_reference_id: string
          p_required_g: number
          p_variant_id: string
        }
        Returns: number
      }
      ensure_portogel_production_material: {
        Args: { p_production_fact_id: string; p_required_g: number }
        Returns: number
      }
      ensure_trufa_pack_production_material: {
        Args: {
          v_ref: string
          v_ref_type: string
          v_required: number
          v_variant: string
        }
        Returns: undefined
      }
      fin_e3_associate_statement_evidence_v1: {
        Args: {
          p_account: string
          p_file_name: string
          p_file_type: string
          p_groups: Json
        }
        Returns: Json
      }
      fin_e3_bank_statement_batch_internal: {
        Args: {
          p_account: string
          p_file_name: string
          p_file_type: string
          p_rows: Json
        }
        Returns: Json
      }
      fin_e3_card_writer_status_v1: {
        Args: { p_account: string }
        Returns: Json
      }
      fin_e3_import_card_purchases_v1: {
        Args: { p_account: string; p_file_name: string; p_rows: Json }
        Returns: Json
      }
      fin_e3_import_new_candidate: {
        Args: {
          p_account: string
          p_category: string
          p_contact: string
          p_date: string
          p_description: string
          p_external: string
          p_file_name: string
          p_file_type: string
          p_hash: string
          p_type: string
          p_value: number
        }
        Returns: Json
      }
      fin_e3_import_statement_batch_legacy_v1: {
        Args: {
          p_account: string
          p_file_name: string
          p_file_type: string
          p_rows: Json
        }
        Returns: Json
      }
      fin_e3_import_statement_batch_v1: {
        Args: {
          p_account: string
          p_file_name: string
          p_file_type: string
          p_rows: Json
        }
        Returns: Json
      }
      fin_e3_reconcile_candidate: {
        Args: {
          p_account: string
          p_date: string
          p_entry: string
          p_external: string
          p_file_name: string
          p_file_type: string
          p_hash: string
          p_mode: string
          p_movement: string
          p_type: string
          p_value: number
        }
        Returns: Json
      }
      fin_e3_request_card_authorization_v1: {
        Args: { p_account: string }
        Returns: Json
      }
      fin_e3_statement_evidence_state_v1: {
        Args: {
          p_account: string
          p_end: string
          p_hashes: string[]
          p_start: string
        }
        Returns: Json
      }
      fin_e3_statement_writer_status_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      fin_g3_prepare_owner_residual_v1: {
        Args: {
          p_account: string
          p_file_digest: string
          p_file_name: string
          p_id: string
          p_payload: Json
        }
        Returns: Json
      }
      fin_mc_admin_create_personal_v1: {
        Args: { p_holder: string; p_id: string; p_name: string }
        Returns: string
      }
      fin_mc_admin_grant_v1: {
        Args: { p_context: string; p_enable: boolean }
        Returns: undefined
      }
      fin_mc_admin_status_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      fin_mc_can_access: {
        Args: { p_context: string; p_write: boolean }
        Returns: boolean
      }
      fin_mc_composite_history_v1: {
        Args: { p_context: string; p_limit?: number; p_offset?: number }
        Returns: Json
      }
      fin_mc_composite_status_v1: {
        Args: { p_context: string; p_group?: string }
        Returns: Json
      }
      fin_mc_create_private_context_v1: {
        Args: { p_id: string; p_model: string; p_name: string }
        Returns: string
      }
      fin_mc_family_accept_v1: {
        Args: { p_family: string }
        Returns: undefined
      }
      fin_mc_family_access_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      fin_mc_family_cash_position_v1: {
        Args: { p_family: string }
        Returns: Json
      }
      fin_mc_family_invite_v1: {
        Args: { p_family: string; p_recipient: string }
        Returns: undefined
      }
      fin_mc_family_members_v1: {
        Args: { p_family: string }
        Returns: {
          access_level: string
          member_id: string
          member_state: string
        }[]
      }
      fin_mc_family_pending_invites_v1: {
        Args: Record<PropertyKey, never>
        Returns: {
          expires_at: string
          family_id: string
          family_name: string
        }[]
      }
      fin_mc_family_remove_v1: {
        Args: { p_family: string; p_member: string }
        Returns: undefined
      }
      fin_mc_family_share_cash_v1: {
        Args: { p_enable: boolean; p_family: string; p_personal: string }
        Returns: undefined
      }
      fin_mc_import_new_facts_v1: {
        Args: {
          p_account: string
          p_context: string
          p_file_digest: string
          p_file_name: string
          p_file_type: string
          p_kind: string
          p_rows: Json
        }
        Returns: Json
      }
      fin_mc_import_scope_v1: {
        Args: { p_account: string; p_context: string; p_kind: string }
        Returns: Json
      }
      fin_mc_oauth_account_state_v1: {
        Args: {
          p_account: string
          p_context: string
          p_from: string
          p_kind: string
          p_limit?: number
          p_offset?: number
          p_to: string
        }
        Returns: Json
      }
      fin_mc_oauth_import_new_v1: {
        Args: {
          p_account: string
          p_context: string
          p_file_digest: string
          p_file_name: string
          p_file_type: string
          p_kind: string
          p_rows: Json
        }
        Returns: Json
      }
      fin_mc_oauth_reconcile_v1: {
        Args: {
          p_account: string
          p_context: string
          p_date: string
          p_description: string
          p_external: string
          p_file_digest: string
          p_file_name: string
          p_file_type: string
          p_mode: string
          p_target: string
          p_type: string
          p_value: number
        }
        Returns: Json
      }
      fin_mc_oauth_references_v1: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      fin_mc_own_transfer_v1: {
        Args: {
          p_context: string
          p_from: string
          p_in: Json
          p_in_digest: string
          p_in_name: string
          p_in_type: string
          p_out: Json
          p_out_digest: string
          p_out_name: string
          p_out_type: string
          p_to: string
        }
        Returns: Json
      }
      fin_mc_personal_classify_entry_v1: {
        Args: {
          p_category: string
          p_context: string
          p_entry: string
          p_expected_category: string
        }
        Returns: Json
      }
      fin_mc_personal_create_account_v1: {
        Args: {
          p_bank: string
          p_context: string
          p_id: string
          p_initial: number
          p_name: string
          p_opening: string
          p_type: string
        }
        Returns: Json
      }
      fin_mc_personal_create_category_v1: {
        Args: {
          p_context: string
          p_id: string
          p_name: string
          p_type: string
        }
        Returns: Json
      }
      fin_mc_personal_economic_totals_v1: {
        Args: { p_context: string; p_from: string; p_to: string }
        Returns: Json
      }
      fin_mc_personal_edit_opening_v1: {
        Args: {
          p_account: string
          p_context: string
          p_expected_initial: number
          p_expected_opening: string
          p_initial: number
          p_opening: string
        }
        Returns: Json
      }
      fin_mc_reconcile_bank_fact_v1: {
        Args: {
          p_account: string
          p_context: string
          p_date: string
          p_description: string
          p_external: string
          p_file_digest: string
          p_file_name: string
          p_file_type: string
          p_mode: string
          p_target: string
          p_type: string
          p_value: number
        }
        Returns: Json
      }
      fin_mc_record_manual_obligation_v1: {
        Args: {
          p_account?: string
          p_category?: string
          p_context: string
          p_description: string
          p_due: string
          p_request: string
          p_type: string
          p_value: number
        }
        Returns: Json
      }
      fin_mc_reverse_composite_v1: {
        Args: {
          p_context: string
          p_group: string
          p_kind: string
          p_reason: string
        }
        Returns: Json
      }
      fin_mc_settle_card_invoice_v1: {
        Args: {
          p_allocations: Json
          p_amount: number
          p_bank: string
          p_card: string
          p_context: string
          p_date: string
          p_description: string
          p_digest: string
          p_external: string
          p_file_name: string
          p_file_type: string
        }
        Returns: Json
      }
      fin_op02_apply_reviewed_residual_v1: {
        Args: { p_id: string }
        Returns: Json
      }
      fin_op02_reviewed_residual_preview_v1: {
        Args: { p_id: string }
        Returns: Json
      }
      fin_rc01_c_admit_new_shopee_receivable_v1: {
        Args: { p_evidence: Json; p_order_id: string }
        Returns: Json
      }
      finalize_order_separation: { Args: { p_order_id: string }; Returns: Json }
      finalize_order_separation_unguarded_01b: {
        Args: { p_order_id: string }
        Returns: Json
      }
      finalize_partial_purchase: {
        Args: { p_id: string; p_reason: string }
        Returns: Json
      }
      finance_agent_dispatch_v1: {
        Args: {
          p_action: string
          p_actor: string
          p_idempotency_key?: string
          p_payload: Json
        }
        Returns: Json
      }
      finish_shopee_cycle: {
        Args: {
          p_candidate_order_sn: string
          p_channel_account_id: string
          p_code: string
          p_lease_id: string
          p_outcome: string
          p_page: Json
        }
        Returns: Json
      }
      finish_shopee_d11_blocked_probe: {
        Args: {
          p_account: string
          p_hash: string
          p_lease: string
          p_order: string
          p_revision: number
        }
        Returns: Json
      }
      finish_shopee_d11_discovery: {
        Args: {
          p_account: string
          p_detail_hashes: Json
          p_lease: string
          p_list_hash: string
          p_revision: number
        }
        Returns: Json
      }
      finish_shopee_d11_preflight: {
        Args: {
          p_account: string
          p_candidate: string
          p_code: string
          p_lease: string
          p_revision: number
        }
        Returns: Json
      }
      finish_shopee_d11_unconfirmed: {
        Args: {
          p_account: string
          p_attempt: string
          p_candidate: string
          p_effect: string
          p_evidence: string
          p_lease: string
          p_revision: number
        }
        Returns: Json
      }
      finish_shopee_engine_transition: {
        Args: {
          p_account: string
          p_evidence: string
          p_expected_generation: number
          p_receipt: string
          p_request: string
        }
        Returns: Json
      }
      get_purchase_price_reference: {
        Args: {
          p_conversion_factor: number
          p_product_id: string
          p_purchase_presentation_id: string
          p_purchase_unit_label: string
          p_supplier_contact_id: string
          p_variant_id: string
        }
        Returns: number
      }
      get_supplier_delivery_plan: {
        Args: { p_reference_time?: string; p_supplier_contact_id: string }
        Returns: Json
      }
      glucodry_convert_physical_stock: {
        Args: {
          p_confirmed: boolean
          p_direction: string
          p_event_key: string
          p_location_id: string
          p_sacks: number
        }
        Returns: Json
      }
      glucodry_move_sealed_internal: {
        Args: {
          p_delta: number
          p_event_key: string
          p_location_id: string
          p_notes: string
          p_reference_id: string
          p_reference_type: string
        }
        Returns: undefined
      }
      health_can_manage_athlete_access: {
        Args: { p_athlete_id: string }
        Returns: boolean
      }
      health_can_read_athlete: {
        Args: { p_athlete_id: string }
        Returns: boolean
      }
      health_can_write_athlete: {
        Args: { p_athlete_id: string }
        Returns: boolean
      }
      health_cch_assess_cycle: { Args: { p_program_id: string }; Returns: Json }
      health_cch_assess_cycle_v10: {
        Args: { p_program_id: string }
        Returns: Json
      }
      health_cch_assess_cycle_v3: {
        Args: { p_program_id: string }
        Returns: Json
      }
      health_cch_assess_cycle_v4: {
        Args: { p_program_id: string }
        Returns: Json
      }
      health_cch_assess_cycle_v5: {
        Args: { p_program_id: string }
        Returns: Json
      }
      health_cch_assess_cycle_v7: {
        Args: { p_program_id: string }
        Returns: Json
      }
      health_cch_assess_cycle_v8: {
        Args: { p_program_id: string }
        Returns: Json
      }
      health_cch_assess_equipment_history: {
        Args: { p_program_id: string }
        Returns: Json
      }
      health_cch_assess_execution_v10: {
        Args: { p_program_id: string }
        Returns: Json
      }
      health_cch_confirm_workout_equipment: {
        Args: { p_equipment_label: string; p_workout_exercise_id: string }
        Returns: undefined
      }
      health_cch_e2_edit_draft_exercise: {
        Args: {
          p_operation: string
          p_other_template_exercise_id?: string
          p_reason?: string
          p_replacement_exercise_id?: string
          p_template_exercise_id: string
        }
        Returns: Json
      }
      health_cch_e2_update_draft_prescription: {
        Args: {
          p_expected: Json
          p_expected_version_id: string
          p_proposed: Json
          p_reason: string
          p_template_exercise_id: string
        }
        Returns: Json
      }
      health_cch_generate_guided_cycle: {
        Args: {
          p_availability?: string
          p_goal: string
          p_program_id: string
          p_strategy: string
        }
        Returns: string
      }
      health_cch_generate_guided_cycle_v10: {
        Args: {
          p_allow_targeted_set_proposal?: boolean
          p_availability: string
          p_goal: string
          p_priority_muscle_id?: string
          p_program_id: string
          p_recovery_report?: string
          p_strategy: string
          p_symptom_report?: string
        }
        Returns: string
      }
      health_cch_generate_guided_cycle_v3: {
        Args: {
          p_availability: string
          p_goal: string
          p_priority_muscle_id?: string
          p_program_id: string
          p_strategy: string
        }
        Returns: string
      }
      health_cch_generate_guided_cycle_v4: {
        Args: {
          p_allow_targeted_set_proposal?: boolean
          p_availability: string
          p_goal: string
          p_priority_muscle_id?: string
          p_program_id: string
          p_strategy: string
        }
        Returns: string
      }
      health_cch_generate_guided_cycle_v5: {
        Args: {
          p_allow_targeted_set_proposal?: boolean
          p_availability: string
          p_goal: string
          p_priority_muscle_id?: string
          p_program_id: string
          p_strategy: string
        }
        Returns: string
      }
      health_cch_generate_guided_cycle_v6: {
        Args: {
          p_allow_targeted_set_proposal?: boolean
          p_availability: string
          p_goal: string
          p_priority_muscle_id?: string
          p_program_id: string
          p_recovery_report?: string
          p_strategy: string
          p_symptom_report?: string
        }
        Returns: string
      }
      health_cch_generate_guided_cycle_v7: {
        Args: {
          p_allow_targeted_set_proposal?: boolean
          p_availability: string
          p_goal: string
          p_priority_muscle_id?: string
          p_program_id: string
          p_recovery_report?: string
          p_strategy: string
          p_symptom_report?: string
        }
        Returns: string
      }
      health_cch_generate_guided_cycle_v8: {
        Args: {
          p_allow_targeted_set_proposal?: boolean
          p_availability: string
          p_goal: string
          p_priority_muscle_id?: string
          p_program_id: string
          p_recovery_report?: string
          p_strategy: string
          p_symptom_report?: string
        }
        Returns: string
      }
      health_cch_generate_guided_cycle_v9: {
        Args: {
          p_allow_targeted_set_proposal?: boolean
          p_availability: string
          p_goal: string
          p_priority_muscle_id?: string
          p_program_id: string
          p_recovery_report?: string
          p_strategy: string
          p_symptom_report?: string
        }
        Returns: string
      }
      health_cch_prepare_next_cycle: {
        Args: { p_program_id: string }
        Returns: string
      }
      health_cch_save_load_increment: {
        Args: {
          p_athlete_id: string
          p_equipment_label: string
          p_exercise_id: string
          p_increment: number
          p_load_unit: string
        }
        Returns: undefined
      }
      health_d01_log_catalog_preparation: {
        Args: {
          p_fat: string
          p_food: string
          p_meal: string
          p_method: string
          p_origin: string
          p_quantity: number
          p_request: string
          p_unit: string
        }
        Returns: string
      }
      health_d01_log_hydration: {
        Args: {
          p_athlete: string
          p_beverage: string
          p_container: string
          p_date: string
          p_request: string
          p_volume: number
        }
        Returns: string
      }
      health_d01_log_quick_meal_preparation: {
        Args: {
          p_athlete_id: string
          p_client_event_id: string
          p_description: string
          p_fat: string
          p_log_date: string
          p_meal_type: string
          p_method: string
        }
        Returns: string
      }
      health_d01_plan_meal: {
        Args: {
          p_athlete_id: string
          p_date: string
          p_description: string
          p_meal_type: string
          p_request: string
        }
        Returns: string
      }
      health_d01_plan_meal_preparation: {
        Args: {
          p_athlete_id: string
          p_date: string
          p_description: string
          p_fat: string
          p_meal_type: string
          p_method: string
          p_request: string
        }
        Returns: string
      }
      health_d01_resolve_meal: {
        Args: {
          p_action: string
          p_athlete_id: string
          p_date: string
          p_intention: string
        }
        Returns: string
      }
      health_d01_save_hydration_preferences: {
        Args: {
          p_athlete: string
          p_expected_at: string
          p_favorites: Json
          p_goal: number
        }
        Returns: string
      }
      health_d01_void_hydration: {
        Args: {
          p_athlete: string
          p_date: string
          p_entry: string
          p_reason: string
        }
        Returns: string
      }
      health_d02_confirm_composition: {
        Args: {
          p_athlete: string
          p_date: string
          p_original: string
          p_parts: Json
          p_request: string
        }
        Returns: string[]
      }
      health_f19_cancel_interval: {
        Args: { p_client_event_id: string; p_interval_id: string }
        Returns: string
      }
      health_f19_finish_rest: {
        Args: {
          p_client_event_id: string
          p_next_workout_exercise_id?: string
          p_rest_interval_id: string
          p_start_next_work?: boolean
        }
        Returns: {
          next_work_interval_id: string
          rest_interval_id: string
        }[]
      }
      health_f19_finish_work_start_rest: {
        Args: {
          p_client_event_id: string
          p_load_unit?: string
          p_load_value?: number
          p_reps?: number
          p_rir?: number
          p_work_interval_id: string
        }
        Returns: {
          rest_interval_id: string
          workout_set_id: string
        }[]
      }
      health_f19_pause_workout: {
        Args: { p_client_event_id: string; p_session_id: string }
        Returns: string
      }
      health_f19_resume_workout: {
        Args: { p_client_event_id: string; p_session_id: string }
        Returns: string
      }
      health_f19_start_work_interval: {
        Args: { p_client_event_id: string; p_workout_exercise_id: string }
        Returns: string
      }
      health_f20_add_segment: {
        Args: {
          p_activity_id: string
          p_avg_hr_bpm?: number
          p_cadence_spm?: number
          p_client_event_id: string
          p_distance_meters?: number
          p_duration_seconds?: number
          p_label?: string
          p_notes?: string
          p_segment_type?: string
        }
        Returns: string
      }
      health_f20_complete_activity: {
        Args: {
          p_activity_id: string
          p_avg_hr_bpm?: number
          p_cadence_spm?: number
          p_calories_kcal?: number
          p_client_event_id: string
          p_distance_meters?: number
          p_elevation_gain_m?: number
          p_max_hr_bpm?: number
          p_notes?: string
          p_rpe?: number
          p_steps?: number
        }
        Returns: string
      }
      health_f20_create_manual_activity: {
        Args: {
          p_athlete_id: string
          p_avg_hr_bpm?: number
          p_cadence_spm?: number
          p_calories_kcal?: number
          p_client_event_id: string
          p_distance_meters?: number
          p_duration_seconds: number
          p_elevation_gain_m?: number
          p_max_hr_bpm?: number
          p_modality_code: string
          p_notes?: string
          p_rpe?: number
          p_started_at: string
          p_steps?: number
          p_title: string
        }
        Returns: string
      }
      health_f20_pause_activity: {
        Args: { p_activity_id: string; p_client_event_id: string }
        Returns: string
      }
      health_f20_resume_activity: {
        Args: { p_activity_id: string; p_client_event_id: string }
        Returns: string
      }
      health_f20_start_activity: {
        Args: {
          p_athlete_id: string
          p_client_event_id: string
          p_modality_code: string
          p_title: string
        }
        Returns: string
      }
      health_f21_update_activity_session: {
        Args: {
          p_activity_id: string
          p_avg_hr_bpm?: number
          p_cadence_spm?: number
          p_calories_kcal?: number
          p_client_event_id: string
          p_distance_meters?: number
          p_duration_seconds: number
          p_elevation_gain_m?: number
          p_max_hr_bpm?: number
          p_modality_code: string
          p_notes?: string
          p_rpe?: number
          p_started_at: string
          p_steps?: number
          p_title: string
        }
        Returns: string
      }
      health_f21_update_historical_set: {
        Args: {
          p_client_event_id: string
          p_load_unit: string
          p_load_value: number
          p_reps: number
          p_rest_seconds?: number
          p_rir: number
          p_set_id: string
        }
        Returns: string
      }
      health_f21_update_workout_session: {
        Args: {
          p_client_event_id: string
          p_ended_at: string
          p_notes?: string
          p_session_id: string
          p_started_at: string
        }
        Returns: string
      }
      health_f21_void_activity_session: {
        Args: {
          p_activity_id: string
          p_client_event_id: string
          p_reason: string
        }
        Returns: string
      }
      health_f21_void_workout_session: {
        Args: {
          p_client_event_id: string
          p_reason: string
          p_session_id: string
        }
        Returns: string
      }
      health_f22_assert_program_version_structure: {
        Args: { p_program_version_id: string }
        Returns: undefined
      }
      health_f22_refresh_exercise_calibration: {
        Args: { p_athlete_id: string; p_exercise_id: string }
        Returns: undefined
      }
      health_m3_create_program_draft: {
        Args: { p_athlete_id: string; p_name: string }
        Returns: {
          program_id: string
          program_version_id: string
        }[]
      }
      health_m3_publish_program_version: {
        Args: { p_program_version_id: string }
        Returns: {
          program_id: string
          queued_count: number
        }[]
      }
      health_m4_add_exercise: {
        Args: {
          p_client_event_id: string
          p_exercise_id: string
          p_session_id: string
        }
        Returns: string
      }
      health_m4_complete_workout: {
        Args: { p_client_event_id: string; p_session_id: string }
        Returns: string
      }
      health_m4_log_set: {
        Args: {
          p_client_event_id: string
          p_load_unit: string
          p_load_value: number
          p_reps: number
          p_rest_seconds?: number
          p_rir: number
          p_session_id: string
          p_set_number: number
          p_set_type: string
          p_workout_exercise_id: string
        }
        Returns: string
      }
      health_m4_replace_exercise: {
        Args: {
          p_client_event_id: string
          p_replacement_exercise_id: string
          p_workout_exercise_id: string
        }
        Returns: string
      }
      health_m4_skip_exercise: {
        Args: { p_client_event_id: string; p_workout_exercise_id: string }
        Returns: string
      }
      health_m4_start_workout: {
        Args: { p_client_event_id: string; p_queue_entry_id: string }
        Returns: string
      }
      health_m4_update_set: {
        Args: {
          p_client_event_id: string
          p_load_unit: string
          p_load_value: number
          p_reps: number
          p_rest_seconds?: number
          p_rir: number
          p_set_id: string
        }
        Returns: string
      }
      health_m5_complete_food_log_day: {
        Args: { p_client_event_id?: string; p_day_id: string }
        Returns: string
      }
      health_m5_correct_meal_item: {
        Args: {
          p_client_event_id: string
          p_confidence?: string
          p_correction_reason?: string
          p_data_source?: string
          p_estimation_method?: string
          p_food_id?: string
          p_household_measure_text?: string
          p_item_name: string
          p_original_item_id: string
          p_preparation_state?: string
          p_quantity?: number
          p_recipe_version_id?: string
          p_unit_code?: string
        }
        Returns: string
      }
      health_m5_create_nutrition_plan_draft: {
        Args: {
          p_athlete_id: string
          p_goal_id?: string
          p_goal_phase_id?: string
          p_name: string
          p_strategy_type?: string
          p_title?: string
        }
        Returns: {
          plan_id: string
          plan_version_id: string
        }[]
      }
      health_m5_create_recipe_draft: {
        Args: { p_athlete_id: string; p_name: string; p_title?: string }
        Returns: {
          recipe_id: string
          recipe_version_id: string
        }[]
      }
      health_m5_log_meal_item: {
        Args: {
          p_client_event_id: string
          p_confidence?: string
          p_data_source?: string
          p_estimation_method?: string
          p_food_id?: string
          p_household_measure_text?: string
          p_item_name: string
          p_meal_log_id: string
          p_preparation_state?: string
          p_quantity?: number
          p_recipe_version_id?: string
          p_unit_code?: string
        }
        Returns: string
      }
      health_m5_log_quick_meal: {
        Args: {
          p_athlete_id: string
          p_client_event_id: string
          p_description: string
          p_log_date: string
          p_meal_type: string
        }
        Returns: string
      }
      health_m5_publish_nutrition_plan_version: {
        Args: { p_plan_version_id: string }
        Returns: {
          plan_id: string
          published_version_id: string
        }[]
      }
      health_m5_publish_recipe_version: {
        Args: { p_recipe_version_id: string }
        Returns: {
          published_version_id: string
          recipe_id: string
        }[]
      }
      health_m5_reopen_food_log_day: {
        Args: { p_client_event_id?: string; p_day_id: string }
        Returns: string
      }
      health_m5_void_meal_item: {
        Args: {
          p_client_event_id: string
          p_item_id: string
          p_reason?: string
        }
        Returns: string
      }
      health_m6_refresh_daily_state: {
        Args: { p_athlete_id: string; p_state_date: string }
        Returns: string
      }
      health_m6_refresh_rolling_state: {
        Args: {
          p_athlete_id: string
          p_window_days?: number
          p_window_end_date: string
        }
        Returns: string
      }
      health_m6_target_status: {
        Args: { p_max: number; p_min: number; p_value: number }
        Returns: string
      }
      health_m7_evaluate_nutrition_decision: {
        Args: {
          p_as_of_date: string
          p_athlete_id: string
          p_window_days?: number
        }
        Returns: string
      }
      health_m8_record_body_assessment: {
        Args: {
          p_athlete_id: string
          p_client_event_id: string
          p_conditions?: Json
          p_confidence?: string
          p_data_source?: string
          p_measurements: Json
          p_notes?: string
          p_observed_at: string
          p_observed_on: string
          p_supersedes_assessment_id?: string
        }
        Returns: string
      }
      health_m8_refresh_body_state: {
        Args: {
          p_as_of_date: string
          p_athlete_id: string
          p_window_days?: number
        }
        Returns: string
      }
      health_m8_register_body_photo_set: {
        Args: {
          p_assessment_id?: string
          p_athlete_id: string
          p_captured_at: string
          p_captured_on: string
          p_conditions?: Json
          p_notes?: string
          p_photo_set_id: string
          p_photos: Json
        }
        Returns: string
      }
      health_m8_void_body_assessment: {
        Args: { p_assessment_id: string; p_reason: string }
        Returns: string
      }
      health_m8_void_body_photo_set: {
        Args: { p_photo_set_id: string; p_reason: string }
        Returns: string
      }
      health_m9_confirm_clinical_extraction: {
        Args: { p_extraction_id: string }
        Returns: string
      }
      health_m9_record_device_observations: {
        Args: { p_athlete_id: string; p_observations: Json }
        Returns: number
      }
      health_m9_record_lab_report: {
        Args: {
          p_athlete_id: string
          p_client_event_id: string
          p_collected_at?: string
          p_collection_context?: Json
          p_confidence?: string
          p_data_source?: string
          p_document_id?: string
          p_extraction_id?: string
          p_fasting_status?: string
          p_laboratory_name?: string
          p_notes?: string
          p_resulted_at?: string
          p_results: Json
          p_supersedes_lab_report_id?: string
        }
        Returns: string
      }
      health_m9_record_recovery_checkin: {
        Args: {
          p_athlete_id: string
          p_checkin_event_id: string
          p_client_event_id?: string
          p_confidence?: string
          p_data_source?: string
          p_metric_code: string
          p_observed_at: string
          p_observed_on: string
          p_raw_text?: string
          p_supersedes_checkin_id?: string
          p_value_ordinal?: number
        }
        Returns: string
      }
      health_m9_record_sleep_period: {
        Args: {
          p_athlete_id: string
          p_awake_during_period_minutes?: number
          p_awakenings_count?: number
          p_bed_at?: string
          p_client_event_id?: string
          p_confidence?: string
          p_data_source?: string
          p_declared_sleep_minutes?: number
          p_final_wake_at?: string
          p_notes?: string
          p_out_of_bed_at?: string
          p_period_type?: string
          p_sleep_date: string
          p_sleep_start_at?: string
          p_supersedes_sleep_period_id?: string
          p_timezone?: string
        }
        Returns: string
      }
      health_m9_record_vital_observation: {
        Args: {
          p_athlete_id: string
          p_client_event_id: string
          p_condition_text: string
          p_confidence: string
          p_data_source: string
          p_device_text: string
          p_metric_code: string
          p_numeric_value: number
          p_observed_at: string
          p_observed_on: string
          p_secondary_numeric_value: number
          p_supersedes_vital_observation_id: string
          p_unit_code: string
        }
        Returns: string
      }
      health_m9_refresh_biomarker_state: {
        Args: { p_as_of_date: string; p_athlete_id: string }
        Returns: number
      }
      health_m9_refresh_sleep_recovery_state: {
        Args: {
          p_as_of_date: string
          p_athlete_id: string
          p_window_days: number
        }
        Returns: string
      }
      health_m9_register_clinical_document: {
        Args: {
          p_athlete_id: string
          p_data_source: string
          p_document_date: string
          p_document_id: string
          p_document_type: string
          p_mime_type: string
          p_notes: string
          p_object_path: string
          p_original_filename: string
          p_provider_name: string
          p_sha256: string
        }
        Returns: string
      }
      health_m9_reject_clinical_extraction: {
        Args: { p_extraction_id: string; p_reason: string }
        Returns: string
      }
      health_m9_stage_clinical_extraction: {
        Args: {
          p_document_id: string
          p_engine_provider?: string
          p_engine_version?: string
          p_error_message?: string
          p_extraction_id: string
          p_field_confidences?: Json
          p_status: string
          p_structured_payload?: Json
          p_warnings?: Json
        }
        Returns: string
      }
      health_m9_void_clinical_document: {
        Args: { p_document_id: string; p_reason: string }
        Returns: string
      }
      health_m9_void_device_observation: {
        Args: { p_observation_id: string; p_reason: string }
        Returns: string
      }
      health_m9_void_lab_report: {
        Args: { p_lab_report_id: string; p_reason: string }
        Returns: string
      }
      health_m9_void_recovery_checkin: {
        Args: { p_checkin_id: string; p_reason: string }
        Returns: string
      }
      health_m9_void_sleep_period: {
        Args: { p_reason: string; p_sleep_period_id: string }
        Returns: string
      }
      health_m9_void_vital_observation: {
        Args: { p_reason: string; p_vital_observation_id: string }
        Returns: string
      }
      import_shopee_order_with_stock: {
        Args: { p_items: Json; p_order: Json }
        Returns: Json
      }
      import_shopee_order_with_stock_unguarded_01b: {
        Args: { p_items: Json; p_order: Json }
        Returns: Json
      }
      integrated_salary_closing: {
        Args: {
          p_closing_id: string
          p_due_date: string
          p_expected?: Json
          p_first: Json
          p_prior: string[]
        }
        Returns: Json
      }
      link_order_to_existing_financial_entry: {
        Args: {
          p_description: string
          p_financial_entry_id: string
          p_notes: string
          p_order_id: string
          p_value: number
        }
        Returns: string
      }
      link_order_to_existing_financial_entry_unguarded_01b: {
        Args: {
          p_allocated_value: number
          p_entry_id: string
          p_marketplace_account?: string
          p_order_id: string
          p_sales_channel: string
        }
        Returns: string
      }
      list_fin_bank_account_management: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      list_fin_credit_card_management: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      list_financial_salary_terms: {
        Args: Record<PropertyKey, never>
        Returns: {
          contact_id: string
          contact_name: string
          currently_effective: boolean
          effective_from: string
          employee_name: string
          employee_user_id: string
          mode: string
          monthly_amount: number
          revision: number
        }[]
      }
      list_salary_card_allocations: {
        Args: { p_target: string }
        Returns: Json
      }
      list_salary_closing_candidates: {
        Args: { p_end: string; p_start: string }
        Returns: Json
      }
      maltodextrina_convert_physical_stock: {
        Args: {
          p_confirmed: boolean
          p_direction: string
          p_event_key: string
          p_location_id: string
          p_sacks: number
        }
        Returns: Json
      }
      maltodextrina_move_sealed_internal: {
        Args: {
          p_delta: number
          p_event_key: string
          p_location_id: string
          p_notes: string
          p_reference_id: string
          p_reference_type: string
        }
        Returns: undefined
      }
      map_contact_to_conv_funnel: { Args: { _status: string }; Returns: string }
      map_conv_to_contact_funnel: { Args: { _stage: string }; Returns: string }
      mark_order_separation_printed: {
        Args: { p_order_id: string }
        Returns: Json
      }
      mark_order_separation_printed_unguarded_01b: {
        Args: { p_order_id: string }
        Returns: {
          created_at: string
          finalized_at: string | null
          finalized_by: string | null
          first_printed_at: string | null
          first_printed_by: string | null
          id: string
          logistics_mode: string | null
          operational_destination: string | null
          order_id: string
          print_count: number
          separation_status: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "order_separation"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      mark_shopee_engine_refresh_uncertain: {
        Args: { p_account: string; p_attempt: string }
        Returns: boolean
      }
      merge_contacts: {
        Args: { _duplicate_id: string; _primary_id: string }
        Returns: Json
      }
      normalize_br_phone: { Args: { _raw: string }; Returns: string }
      nucleo_ac01_grant_is_revoked: {
        Args: { p_grant_id: string }
        Returns: boolean
      }
      nucleo_exp04_scope_active: { Args: { p_front: string }; Returns: boolean }
      nucleo_exp04_stage_options: { Args: { p_front: string }; Returns: Json }
      nucleo_identity_assignments_read: {
        Args: { module_id: string }
        Returns: Json
      }
      nucleo_identity_context_read: {
        Args: { assignment_id: string }
        Returns: Json
      }
      owns_campaign: { Args: { _campaign_id: string }; Returns: boolean }
      p2_four_apply_internal: {
        Args: {
          p_action: string
          p_count: number
          p_event_key: string
          p_evidence_reference: string
          p_family: string
          p_location_id: string
          p_presentation_id?: string
          p_reference_id: string
          p_reference_type: string
        }
        Returns: Json
      }
      p2_four_assert_generic_inventory_safe: {
        Args: { p_presentation_id?: string; p_product_id: string }
        Returns: undefined
      }
      p2_four_attest_and_open: {
        Args: {
          p_action: string
          p_count: number
          p_event_key: string
          p_evidence_note: string
          p_family: string
          p_location_id: string
          p_physical_confirmation: boolean
        }
        Returns: Json
      }
      p2_four_dispatch_adapter_candidate: {
        Args: {
          p_commercial_count: number
          p_operational_grams: number
          p_order_id: string
          p_order_item_id: string
          p_presentation_id: string
          p_product_id: string
          p_variant_id: string
        }
        Returns: Json
      }
      p2_four_receipt_adapter_candidate: {
        Args: {
          p_location_id: string
          p_operational_grams: number
          p_presentation_id: string
          p_product_id: string
          p_purchase_count: number
          p_receipt_id: string
          p_receipt_item_id: string
          p_variant_id: string
        }
        Returns: Json
      }
      persist_shopee_engine_consent: {
        Args: { p: Json; p_account: string; p_attempt: string }
        Returns: Json
      }
      persist_shopee_engine_refresh: {
        Args: {
          p_access_ciphertext: string
          p_access_expires: string
          p_account: string
          p_attempt: string
          p_refresh_ciphertext: string
          p_refresh_expires: string
          p_refreshed: string
        }
        Returns: Json
      }
      physical_identity_has_operational_usage: {
        Args: { p_product_id: string; p_variant_id: string }
        Returns: boolean
      }
      plan_production_need: {
        Args: {
          p_order_demands?: Json
          p_product_id: string
          p_quantity: number
          p_scheduled_date?: string
          p_variant_id: string
        }
        Returns: Json
      }
      read_marketplace_seller_sku_consultive: {
        Args: {
          p_channel_account_id: string
          p_external_item_id: string
          p_external_model_id: string
        }
        Returns: Json
      }
      read_shopee_cycle_inspection: {
        Args: { a: string; l: string; rev: number }
        Returns: Json
      }
      read_shopee_cycle_observation: {
        Args: {
          p_account: string
          p_action: string
          p_lease: string
          p_revision: number
        }
        Returns: Json
      }
      read_shopee_cycle_policy: {
        Args: { p_channel_account_id: string }
        Returns: Json
      }
      read_shopee_d11_discovery_scope: {
        Args: { p_account: string; p_lease: string; p_revision: number }
        Returns: Json
      }
      read_shopee_engine_admin_accounts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      read_shopee_engine_lease: {
        Args: { p_account: string; p_lease: string; p_revision: number }
        Returns: Json
      }
      read_shopee_engine_scope: { Args: { p_account: string }; Returns: Json }
      recalculate_contact_payment_metrics: {
        Args: { p_contact_id: string }
        Returns: undefined
      }
      recalculate_production_order_item: {
        Args: { p_item_id: string }
        Returns: undefined
      }
      recalculate_purchase_order_receiving_status: {
        Args: { p_purchase_order_id: string }
        Returns: string
      }
      reconcile_crm_campaign_recipient: {
        Args: { p_recipient_id: string; p_service_message_id: string }
        Returns: Json
      }
      reconcile_marketplace_settlement: {
        Args: { p_entry_ids: string[]; p_payload: Json }
        Returns: string
      }
      reconcile_operational_incident: {
        Args: { p_incident_id: string; p_resolution_note?: string }
        Returns: Json
      }
      reconcile_production_fact_materials: {
        Args: { p_production_fact_id: string }
        Returns: Json
      }
      record_fin_bank_account_observation: {
        Args: {
          p_account_id: string
          p_cutoff_kind: string
          p_observed_balance: number
          p_observed_on: string
          p_source: string
        }
        Returns: string
      }
      record_fin_credit_card_observation: {
        Args: {
          p_account_id: string
          p_available_limit?: number
          p_closing_date?: string
          p_due_date?: string
          p_invoice_state?: string
          p_observed_invoice_amount?: number
          p_observed_on: string
          p_source: string
          p_total_limit?: number
        }
        Returns: string
      }
      record_financial_salary_terms: {
        Args: {
          p_contact_id: string
          p_effective_from: string
          p_expected_revision: number
          p_mode: string
          p_monthly_amount: number
        }
        Returns: Json
      }
      record_manual_inventory_movement: {
        Args: {
          p_event_key: string
          p_location: string
          p_notes: string
          p_operation: string
          p_product_id: string
          p_quantity: number
          p_to_location: string
          p_variant_id: string
        }
        Returns: Json
      }
      record_marketplace_seller_sku_state: {
        Args: {
          p_event_id: string
          p_expected_revision: number
          p_mapping_id: string
          p_payload: Json
        }
        Returns: Json
      }
      record_order_preparation_observation: {
        Args: {
          p_materials: Json
          p_notes: string
          p_observed_at: string
          p_order_id: string
          p_preparation_seconds: number
          p_previous_id: string
          p_request_key: string
          p_volume_count: number
        }
        Returns: string
      }
      record_shopee_cycle_observation: {
        Args: {
          p_account: string
          p_hash: string
          p_lease: string
          p_order: string
          p_payload: Json
          p_received: string
          p_request: string
          p_revision: number
          p_shop: number
          p_started: string
        }
        Returns: Json
      }
      refresh_production_closing_financial_status: {
        Args: { p_closing_id: string }
        Returns: string
      }
      refresh_shopee_oauth_connection_if_current: {
        Args: {
          p_access_ciphertext: string
          p_access_expires_at: string
          p_channel_account_id: string
          p_expected_refresh_ciphertext: string
          p_partner_id: number
          p_refresh_ciphertext: string
          p_refresh_expires_at: string
          p_refreshed_at: string
          p_shop_id: number
        }
        Returns: boolean
      }
      register_historical_marketplace_settlement: {
        Args: {
          p_bank_id: string
          p_entry_id: string
          p_evidence: Json
          p_expected_original: number
          p_external_order_id: string
          p_gross: number
          p_operation_id: string
          p_principal: number
          p_release_date: string
        }
        Returns: Json
      }
      register_historical_purchase_settlement: {
        Args: {
          p_entry_id: string
          p_reason: string
          p_source_entry_id: string
        }
        Returns: Json
      }
      register_intermediate_batch_fact: {
        Args: {
          p_event_key: string
          p_location?: string
          p_occurred_at?: string
          p_output_quantity: number
          p_recipe_id: string
        }
        Returns: Json
      }
      register_production_fact: {
        Args: {
          p_event_key: string
          p_location?: string
          p_occurred_at?: string
          p_operator_name?: string
          p_operator_user_id?: string
          p_product_id: string
          p_production_order_id?: string
          p_quantity: number
          p_variant_id: string
        }
        Returns: Json
      }
      register_purchase_billing: {
        Args: { p_installments: Json; p_purchase_order_id: string }
        Returns: Json
      }
      register_purchase_invoice_billing: {
        Args: {
          p_installments: Json
          p_invoice_date: string
          p_purchase_order_id: string
        }
        Returns: Json
      }
      register_supplier_credit: {
        Args: {
          p_effective_date: string
          p_entry_id: string
          p_evidence: string
          p_source_event_id: string
          p_value: number
        }
        Returns: Json
      }
      regularize_purchase_invoice_values: {
        Args: {
          p_access_key: string
          p_installments: Json
          p_invoice_date: string
          p_invoice_number: string
          p_invoice_series: string
          p_item_prices: Json
          p_purchase_order_id: string
          p_reason: string
        }
        Returns: Json
      }
      report_operational_incident: {
        Args: {
          p_applied_quantity?: number
          p_area: string
          p_description?: string
          p_expected_quantity?: number
          p_incident_type: string
          p_metadata?: Json
          p_product_id?: string
          p_source_id?: string
          p_source_type?: string
          p_title: string
          p_unit?: string
          p_variant_id?: string
        }
        Returns: Json
      }
      reserve_shopee_d11_blocked_probe: {
        Args: { p_account: string; p_lease: string; p_revision: number }
        Returns: Json
      }
      resolve_shopee_d11_effect: {
        Args: {
          p_account: string
          p_attempt: string
          p_effect: string
          p_hash: string
          p_lease: string
          p_observation: string
          p_outcome: string
          p_revision: number
        }
        Returns: Json
      }
      resolve_shopee_d11_evidenced: {
        Args: {
          p_account: string
          p_attempt: string
          p_effect: string
          p_evidence: string
          p_hash: string
          p_lease: string
          p_observation: string
          p_outcome: string
          p_revision: number
        }
        Returns: Json
      }
      resolve_shopee_d11_fiscal_rejection: {
        Args: {
          p_account: string
          p_attempt: string
          p_effect: string
          p_error_code: string
          p_evidence: string
          p_hash: string
          p_lease: string
          p_observation: string
          p_outcome: string
          p_revision: number
        }
        Returns: Json
      }
      resolve_shopee_shipping_arrangement: {
        Args: {
          p_attempt_id: string
          p_outcome: string
          p_request_hash: string
        }
        Returns: Json
      }
      resolve_shopee_shipping_document: {
        Args: {
          p_attempt_id: string
          p_outcome: string
          p_request_hash: string
        }
        Returns: Json
      }
      resolve_shopee_universal_oauth_state: {
        Args: { p_state_hash: string }
        Returns: {
          auth_user_id: string
          channel_account_id: string
          partner_id: number
          shop_id: number
        }[]
      }
      resume_shopee_adao_f12_staged: {
        Args: { p_channel_account_id: string }
        Returns: Json
      }
      reverse_historical_marketplace_settlement: {
        Args: { p_entry_id: string; p_reason: string }
        Returns: Json
      }
      reverse_historical_purchase_settlement: {
        Args: { p_entry_id: string; p_reason: string }
        Returns: Json
      }
      reverse_production_fact: {
        Args: { p_production_fact_id: string; p_reason: string }
        Returns: Json
      }
      reverse_salary_card_allocation: {
        Args: { p_id: string; p_reason: string }
        Returns: Json
      }
      salary_allocation_source_evidence: {
        Args: { p_id: string }
        Returns: {
          actual_date: string
          budget: number
          legacy_cash: boolean
          source_kind: string
        }[]
      }
      salary_closing_prior_eligibility: {
        Args: { p_end: string; p_entry: string; p_start: string }
        Returns: string
      }
      salary_only_has_fixed_terms: {
        Args: { p_competence: string }
        Returns: boolean
      }
      salary_only_period_has_production: {
        Args: { p_end: string; p_start: string }
        Returns: boolean
      }
      select_shopee_d11_account: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      select_shopee_engine_account: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      set_order_operational_status: {
        Args: { p_order_id: string; p_status: string }
        Returns: Json
      }
      set_order_operational_status_unguarded_01b: {
        Args: { p_order_id: string; p_status: string }
        Returns: Json
      }
      set_product_processes: {
        Args: {
          p_process_ids: string[]
          p_product_id: string
          p_variant_id: string
        }
        Returns: Json
      }
      shopee_d11_push_event: {
        Args: {
          p_accounts: string[]
          p_hash?: string
          p_key: string
          p_lease?: string
          p_operation: string
          p_since: string
        }
        Returns: Json
      }
      shopee_g655_directed: {
        Args: {
          p_account: string
          p_code: string
          p_generation: number
          p_key: string
          p_lease: string
          p_operation: string
          p_revision: number
          p_since: string
          p_until: string
        }
        Returns: Json
      }
      shopee_g656_priscila_directed: {
        Args: {
          p_account: string
          p_code: string
          p_generation: number
          p_key: string
          p_lease: string
          p_operation: string
          p_revision: number
          p_since: string
          p_until: string
        }
        Returns: Json
      }
      shopee_push_dispatch_claim: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      shopee_push_dispatch_finish: {
        Args: { p_generation: number; p_key: string; p_outcome: string }
        Returns: boolean
      }
      shopee_push_runtime_call: {
        Args: {
          p_action: string
          p_args: Json
          p_request: string
          p_role: string
          p_timestamp: number
        }
        Returns: Json
      }
      shopee_push_worker_admission: { Args: { p_key: string }; Returns: Json }
      shopee_push_worker_claim: { Args: { p_key: string }; Returns: number }
      shopee_push_worker_event: { Args: { p_key: string }; Returns: Json }
      shopee_push_worker_finish: {
        Args: { p_code: string; p_generation: number; p_key: string }
        Returns: boolean
      }
      shopee_push_worker_receipt: { Args: { p_key: string }; Returns: Json }
      stage_shopee_adao_f12_discovery: {
        Args: {
          p_channel_account_id: string
          p_checkpoint: Json
          p_completed: boolean
          p_generation: number
          p_lease_id: string
          p_pages: Json
        }
        Returns: Json
      }
      transition_order_status_with_stock: {
        Args: { p_order_id: string; p_status: string }
        Returns: Json
      }
      transition_order_status_with_stock_unguarded_01b: {
        Args: { p_order_id: string; p_status: string }
        Returns: Json
      }
      trufa_pack_convert_physical_stock: {
        Args: {
          p_direction: string
          p_event_key: string
          p_location_id: string
          p_packs: number
          p_physically_confirmed: boolean
          p_variant_id: string
        }
        Returns: Json
      }
      trufa_pack_move_internal: {
        Args: {
          v_delta: number
          v_direction: string
          v_key: string
          v_location: string
          v_ref: string
          v_variant: string
        }
        Returns: undefined
      }
      unclosed_production_sources: {
        Args: { p_end_date: string; p_start_date: string }
        Returns: {
          employee_name: string
          employee_user_id: string
          process_id: string
          process_name_snapshot: string
          quantity: number
          source_date: string
          source_id: string
          source_type: string
          total_value: number
        }[]
      }
      upsert_purchase_replenishment_policy: {
        Args: {
          p_is_active?: boolean
          p_is_preferred?: boolean
          p_lead_time_days: number
          p_notes?: string
          p_product_id: string
          p_safety_days: number
          p_supplier_contact_id: string
          p_variant_id: string
        }
        Returns: Json
      }
      validate_production_closing_integrity: {
        Args: { p_closing_id: string }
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
    Enums: {},
  },
} as const
