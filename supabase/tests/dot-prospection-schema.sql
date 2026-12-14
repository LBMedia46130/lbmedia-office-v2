-- Base éphémère locale uniquement, après dot-schema.sql.
create table website_audits(id uuid primary key default gen_random_uuid(),company_id uuid,website_url text);
create table public.audit_prospection_messages (id uuid not null default gen_random_uuid(),
audit_prospection_id uuid not null,
message_type text not null,
sequence_number integer not null default 1,
recipient_email text not null,
subject text not null,
email_content text not null,
html_content text,
attachment_url text,
smtp_message_id text,
sent_at timestamp with time zone not null default now(),
created_at timestamp with time zone not null default now());
create table public.audit_prospections (id uuid not null default gen_random_uuid(),
company_id uuid not null,
website_audit_id uuid not null,
status text not null default 'draft'::text,
recipient_email text,
recipient_name text,
subject text,
email_content text,
sales_angle text,
attachment_url text,
sent_at timestamp with time zone,
follow_up_at timestamp with time zone,
replied_at timestamp with time zone,
created_at timestamp with time zone not null default now(),
updated_at timestamp with time zone not null default now(),
before_image_url text,
after_image_url text,
sent_subject text,
sent_email_content text,
sent_html_content text,
sent_attachment_url text,
smtp_message_id text,
proposal_type text,
sent_client_report_attached boolean not null default false,
sent_client_report_path text);
alter table public.audit_prospections add constraint audit_prospections_website_audit_id_key UNIQUE (website_audit_id);
alter table public.audit_prospections add constraint audit_prospections_pkey PRIMARY KEY (id);
alter table public.audit_prospection_messages add constraint audit_prospection_messages_pkey PRIMARY KEY (id);
alter table public.audit_prospections add constraint audit_prospections_website_audit_id_fkey FOREIGN KEY (website_audit_id) REFERENCES website_audits(id) ON DELETE CASCADE;
alter table public.audit_prospections add constraint audit_prospections_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.audit_prospection_messages add constraint audit_prospection_messages_audit_prospection_id_fkey FOREIGN KEY (audit_prospection_id) REFERENCES audit_prospections(id) ON DELETE CASCADE;
alter table public.audit_prospections add constraint audit_prospections_proposal_type_check CHECK (((proposal_type IS NULL) OR (proposal_type = ANY (ARRAY['optimization'::text, 'optimization_redesign'::text, 'redesign'::text, 'new_website'::text]))));
alter table public.audit_prospection_messages add constraint audit_prospection_messages_message_type_check CHECK ((message_type = ANY (ARRAY['initial'::text, 'follow_up'::text])));
alter table public.audit_prospections add constraint audit_prospections_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'ready'::text, 'sent'::text, 'follow_up'::text, 'replied'::text, 'stopped'::text])));
alter table audit_prospections enable row level security;
alter table audit_prospection_messages enable row level security;
grant all on website_audits,audit_prospections,audit_prospection_messages to service_role;
