-- Invented values only (security S40).
DROP SCHEMA IF EXISTS prova CASCADE;
CREATE SCHEMA prova;

CREATE TABLE prova.clientes (id integer PRIMARY KEY, nome text NOT NULL);
INSERT INTO prova.clientes SELECT n, 'Cliente ' || n FROM generate_series(1, 25000) AS n;

CREATE TABLE prova.pedidos (
  cliente integer,
  numero integer,
  valor numeric(18, 4),
  taxa numeric,
  PRIMARY KEY (cliente, numero)
);
INSERT INTO prova.pedidos
SELECT c, p, (c * 100 + p) + 0.1234, round((c + p) / 7.0, 10)
FROM generate_series(1, 20) AS c, generate_series(1, 3) AS p;

CREATE TABLE prova.avulsa (nota text);
INSERT INTO prova.avulsa VALUES ('primeira'), ('segunda'), ('segunda');
