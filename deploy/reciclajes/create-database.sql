-- Run locally on the production server with a MySQL administrator.
-- Creates an empty database only; never imports or deletes existing data.
CREATE DATABASE IF NOT EXISTS comptabilitat_reciclajes
  CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

-- Create a dedicated local application user separately, then run migrations.
-- This file intentionally contains no credentials or demonstration data.
