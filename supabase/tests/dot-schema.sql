-- Schéma de recette jetable uniquement, sans données. Référence Office 2.7.3.0.
create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.companies (id uuid not null default gen_random_uuid(),
name text not null,
legal_name text,
email text,
phone text,
website text,
postal_code text,
city text,
is_active boolean not null default true,
relationship_status text not null default 'prospect'::text,
pipeline_stage text not null default 'new'::text,
sector text,
business_description text,
target_audience text,
geographic_area text,
tone_of_voice text,
communication_style text,
services text[] not null default '{}'::text[],
products text[] not null default '{}'::text[],
strengths text[] not null default '{}'::text[],
values text[] not null default '{}'::text[],
seo_keywords text[] not null default '{}'::text[],
geo_keywords text[] not null default '{}'::text[],
competitors text[] not null default '{}'::text[],
preferred_channels text[] not null default '{}'::text[],
publication_frequency text,
editorial_objectives text[] not null default '{}'::text[],
ai_instructions text,
ai_do_not text,
brand_story text,
address text,
address_line_2 text,
state text,
country text,
customer_number text,
siret text,
notes text,
zoho_contact_id text,
siren text,
legal_form text,
ape_code text,
ape_label text,
creation_date date,
employee_range text,
legal_data_updated_at timestamp with time zone,
vat_number text,
linkedin_url text,
facebook_url text,
logo_url text);
create table public.company_contacts (id uuid not null default gen_random_uuid(),
company_id uuid not null,
first_name text not null,
last_name text not null,
job_title text,
email text,
phone text,
mobile text,
is_primary boolean not null default false,
created_at timestamp with time zone not null default now(),
zoho_contact_id text);
create table public.opportunities (id uuid not null default gen_random_uuid(),
company_id uuid not null,
title text not null,
description text,
status text not null default 'new'::text,
value numeric(12,2),
probability integer not null default 0,
expected_close_date date,
source text,
created_at timestamp with time zone not null default now(),
updated_at timestamp with time zone not null default now());
alter table public.opportunities add constraint opportunities_pkey PRIMARY KEY (id);
alter table public.companies add constraint companies_pkey PRIMARY KEY (id);
alter table public.company_contacts add constraint company_contacts_pkey PRIMARY KEY (id);
alter table public.opportunities add constraint opportunities_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.company_contacts add constraint company_contacts_company_id_fkey FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE;
alter table public.opportunities add constraint opportunities_status_check CHECK ((status = ANY (ARRAY['new'::text, 'qualified'::text, 'proposal'::text, 'negotiation'::text, 'won'::text, 'lost'::text])));
alter table public.companies add constraint companies_relationship_status_check CHECK ((relationship_status = ANY (ARRAY['prospect'::text, 'client'::text])));
alter table public.opportunities add constraint opportunities_probability_check CHECK (((probability >= 0) AND (probability <= 100)));
alter table public.companies add constraint companies_pipeline_stage_check CHECK ((pipeline_stage = ANY (ARRAY['new'::text, 'contact'::text, 'meeting'::text, 'proposal'::text, 'negotiation'::text, 'client'::text, 'lost'::text])));
CREATE INDEX companies_name_idx ON public.companies USING btree (name);
CREATE INDEX companies_relationship_status_idx ON public.companies USING btree (relationship_status);
CREATE INDEX companies_pipeline_stage_idx ON public.companies USING btree (pipeline_stage);
CREATE INDEX companies_is_active_idx ON public.companies USING btree (is_active);
CREATE UNIQUE INDEX companies_customer_number_unique_idx ON public.companies USING btree (customer_number) WHERE (customer_number IS NOT NULL);
CREATE UNIQUE INDEX companies_zoho_contact_id_unique_idx ON public.companies USING btree (zoho_contact_id) WHERE (zoho_contact_id IS NOT NULL);
CREATE INDEX companies_siren_idx ON public.companies USING btree (siren);
CREATE INDEX companies_siret_idx ON public.companies USING btree (siret);
CREATE INDEX company_contacts_company_id_idx ON public.company_contacts USING btree (company_id);
CREATE INDEX company_contacts_name_idx ON public.company_contacts USING btree (last_name, first_name);
CREATE UNIQUE INDEX company_contacts_one_primary_idx ON public.company_contacts USING btree (company_id) WHERE (is_primary = true);
CREATE UNIQUE INDEX company_contacts_zoho_contact_id_unique_idx ON public.company_contacts USING btree (zoho_contact_id) WHERE (zoho_contact_id IS NOT NULL);
CREATE INDEX opportunities_company_id_idx ON public.opportunities USING btree (company_id);
CREATE INDEX opportunities_status_idx ON public.opportunities USING btree (status);
CREATE INDEX opportunities_expected_close_date_idx ON public.opportunities USING btree (expected_close_date);
alter table companies enable row level security;
alter table company_contacts enable row level security;
alter table opportunities enable row level security;
grant all on companies,company_contacts,opportunities to service_role,anon,authenticated;
