import { readFileSync } from 'node:fs'
import { defineDatabaseSource } from '@conexus/connector-sdk'

const LOGO = readFileSync(new URL('./logo.svg', import.meta.url), 'utf8')
const LIBPQ = 'https://www.postgresql.org/docs/current/libpq-connect.html'

/** A PostgreSQL database the copy reads directly: the first of the database family. */
export const postgres = defineDatabaseSource({
  id: 'postgresql',
  name: 'PostgreSQL',
  version: '0.1.0',
  category: { 'pt-BR': 'Banco de dados', en: 'Database' },
  summary: {
    'pt-BR': 'Banco de dados relacional, lido direto pelas tabelas que você escolher',
    en: 'Relational database, read directly through the tables you choose',
  },
  logo: LOGO,
  dialect: 'postgresql+psycopg',
  defaultPort: 5432,
  fields: {
    host: {
      label: { 'pt-BR': 'Endereço', en: 'Address' },
      maxLength: 253,
      help: {
        text: {
          'pt-BR': 'O nome do servidor ou o IPv4, sem a porta',
          en: 'The server name or the IPv4 address, without the port',
        },
        url: `${LIBPQ}#LIBPQ-CONNECT-HOST`,
      },
      visible: true,
    },
    port: {
      label: { 'pt-BR': 'Porta', en: 'Port' },
      maxLength: 5,
      help: {
        text: {
          'pt-BR': 'De 1 a 65535; deixe em branco para usar a do PostgreSQL, 5432',
          en: 'From 1 to 65535; leave it empty to use the PostgreSQL one, 5432',
        },
        url: `${LIBPQ}#LIBPQ-CONNECT-PORT`,
      },
      visible: true,
    },
    database: {
      label: { 'pt-BR': 'Banco', en: 'Database' },
      maxLength: 63,
      help: {
        text: {
          'pt-BR': 'O nome do banco que o Conexus vai ler',
          en: 'The name of the database Conexus reads',
        },
        url: `${LIBPQ}#LIBPQ-CONNECT-DBNAME`,
      },
      visible: true,
    },
    user: {
      label: { 'pt-BR': 'Usuário', en: 'User' },
      maxLength: 63,
      help: {
        text: {
          'pt-BR': 'Um usuário só de leitura, criado para o Conexus',
          en: 'A read-only user, created for Conexus',
        },
        url: `${LIBPQ}#LIBPQ-CONNECT-USER`,
      },
      visible: true,
    },
    password: {
      label: { 'pt-BR': 'Senha', en: 'Password' },
      maxLength: 256,
      help: {
        text: {
          'pt-BR': 'A senha desse usuário; fica guardada selada',
          en: "That user's password; it is kept sealed",
        },
        url: `${LIBPQ}#LIBPQ-CONNECT-PASSWORD`,
      },
      visible: false,
    },
  },
})
