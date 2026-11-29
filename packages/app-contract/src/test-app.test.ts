import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { testAppOf, testAppOfHost } from './test-app.ts'

describe('testAppOf', () => {
  test('names the Worker and the host label of a Projeto address', () => {
    assert.deepEqual(testAppOf('tarefas--acme'), {
      worker: 'teste-tarefas--acme',
      label: 'tarefas--acme--teste',
    })
  })

  test('gives two companies with an app of one name two hosts', () => {
    assert.notEqual(testAppOf('tarefas--acme')?.label, testAppOf('tarefas--beta')?.label)
    assert.notEqual(testAppOf('tarefas--acme')?.worker, testAppOf('tarefas--beta')?.worker)
  })

  test('refuses what is not a two-part address that reaches only its own Worker', () => {
    for (const label of [
      'x/../v-abc--acme',
      'a.b--acme',
      'tarefas',
      'tarefas--acme--previa',
      'A--acme',
      '',
      '--acme',
      'a--',
      '-a--acme',
      'a b--acme',
    ]) {
      assert.equal(testAppOf(label), undefined, label)
    }
  })

  test('takes the longest address that still fits a host label', () => {
    const fits = testAppOf(`${'a'.repeat(50)}--acme`)
    assert.equal(fits?.label.length, 63)
    assert.equal(testAppOf(`${'a'.repeat(51)}--acme`), undefined)
  })
})

describe('testAppOfHost', () => {
  test('reads the app from <name>--<nickname>--teste.<domain>', () => {
    assert.deepEqual(testAppOfHost('tarefas--acme--teste.conexusapp.tech', 'conexusapp.tech'), {
      worker: 'teste-tarefas--acme',
      label: 'tarefas--acme--teste',
    })
  })

  test('refuses what is not exactly one test label under the domain', () => {
    for (const host of [
      'conexusapp.tech',
      'tarefas--acme.conexusapp.tech',
      'tarefas--teste.conexusapp.tech',
      'tarefas-teste.conexusapp.tech',
      'x.tarefas--acme--teste.conexusapp.tech',
      '--acme--teste.conexusapp.tech',
      'tarefas--acme--teste.conexusapp.tech.evil.test',
      'tarefas--acme--teste.other.tech',
    ]) {
      assert.equal(testAppOfHost(host, 'conexusapp.tech'), undefined, host)
    }
  })
})
