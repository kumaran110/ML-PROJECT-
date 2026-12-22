-- Migration 001: Initial CASCADEIQ AI relational schema
-- Apply against PostgreSQL via: psql "$DATABASE_URL" -f database/migrations/001_initial_schema.sql
-- See database/schema.sql for full annotated DDL and retention policy notes.
\i ../schema.sql
