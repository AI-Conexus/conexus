import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { testAppOf, testAppOfHost } from './test-app.ts'

describe('testAppOf', () => {
  test('names the Worker and the host label of a plain app id', () => {
    assert.deepEqual(testAppOf('tarefas'), { worker: 'teste-tarefas', label: 'tarefas--teste' })
  })

  test('refuses an id that would reach another Worker or another host', () => {
    for (const id of ['x/../v-abc', 'a.b', 'A', '', '-a', 'a-', 'a--b', 'a b', 'a'.repeat(57)]) {
      assert.equal(testAppOf(id), undefined, id)
    }
  })

  test('takes the longest id that still fits a host label', () => {
    assert.notEqual(testAppOf('a'.repeat(56)), undefined)
  })
})

describe('testAppOfHost', () => {
  test('reads the app from <app>--teste.<domain>', () => {
    assert.deepEqual(testAppOfHost('tarefas--teste.conexusapp.tech', 'conexusapp.tech'), {
      worker: 'teste-tarefas',
      label: 'tarefas--teste',
    })
  })

  test('refuses what is not exactly one test label under the domain', () => {
    for (const host of [
      'conexusapp.tech',
      'tarefas.conexusapp.tech',
      'tarefas-teste.conexusapp.tech',
      'x.tarefas--teste.conexusapp.tech',
      '--teste.conexusapp.tech',
      'empresa--teste.conexusapp.tech.evil.test',
      'tarefas--teste.other.tech',
      `tarefas--teste${'x'.repeat('.conexusapp.tech'.length)}`,
    ]) {
      assert.equal(testAppOfHost(host, 'conexusapp.tech'), undefined, host)
    }
  })
})
