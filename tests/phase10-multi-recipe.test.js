import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { transformWithOxc } from 'vite'
import omeletteRecipe from '../src/data/recipes/omelette.json' with { type: 'json' }
import maggiRecipe from '../src/data/recipes/maggi.json' with { type: 'json' }
import {
  RECIPE_ACTIONS,
  recipeReducer,
  createInitialRecipeState,
} from '../src/engine/recipeReducer.js'
import { GuidanceManager } from '../src/ar/guidanceManager.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const projectRoot = path.resolve(__dirname, '..')
const tempHudPath = path.join(__dirname, '.temp-Phase10-RecipeHUD.js')
const tempStartPath = path.join(__dirname, '.temp-Phase10-StartScreen.js')

let RecipeHUD = null
let StartScreen = null

before(async () => {
  if (typeof globalThis.document === 'undefined') {
    globalThis.document = {
      createElement: (tag) => {
        if (tag === 'canvas') {
          return {
            width: 512,
            height: 140,
            getContext: () => ({
              fillStyle: '',
              strokeStyle: '',
              lineWidth: 1,
              font: '',
              textAlign: '',
              textBaseline: '',
              beginPath: () => {},
              moveTo: () => {},
              lineTo: () => {},
              quadraticCurveTo: () => {},
              closePath: () => {},
              fill: () => {},
              stroke: () => {},
              arc: () => {},
              clearRect: () => {},
              fillText: () => {},
            }),
          }
        }
        return {}
      },
    }
  }

  // Transpile RecipeHUD
  const hudPath = path.join(projectRoot, 'src', 'components', 'hud', 'RecipeHUD.jsx')
  const hudCode = fs.readFileSync(hudPath, 'utf-8').replace(/import\s+['"][^'"]+\.css['"];?/g, '')
  const transformedHud = await transformWithOxc(hudCode, 'RecipeHUD.jsx')
  fs.writeFileSync(tempHudPath, transformedHud.code, 'utf-8')
  RecipeHUD = (await import(pathToFileURL(tempHudPath).href)).RecipeHUD

  // Transpile StartScreen (resolve relative recipe JSON imports to src/data/recipes/)
  const startPath = path.join(projectRoot, 'src', 'components', 'StartScreen.jsx')
  let startCode = fs.readFileSync(startPath, 'utf-8').replace(/import\s+['"][^'"]+\.css['"];?/g, '')
  startCode = startCode.replace(
    /from\s+['"]\.\.\/data\/recipes\/(omelette|maggi)\.json['"]/g,
    (_, name) => `from '../src/data/recipes/${name}.json' with { type: 'json' }`
  )
  const transformedStart = await transformWithOxc(startCode, 'StartScreen.jsx')
  fs.writeFileSync(tempStartPath, transformedStart.code, 'utf-8')
  StartScreen = (await import(pathToFileURL(tempStartPath).href)).default
})

after(() => {
  for (const p of [tempHudPath, tempStartPath]) {
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p)
    } catch {}
  }
})

function createMockEngine(recipe, stepNumber, overrides = {}) {
  const steps = recipe.steps
  const stepIdx = stepNumber - 1
  const currentStep = steps[stepIdx] || steps[0]
  return {
    recipe,
    steps,
    totalSteps: steps.length,
    currentStepIndex: stepIdx,
    currentStepNumber: stepNumber,
    currentStep,
    completedSteps: overrides.completedSteps || [],
    progress: overrides.progress ?? Math.round((stepIdx / steps.length) * 100),
    timer: overrides.timer || {
      isRunning: false,
      isFinished: false,
      remaining: currentStep.timerSeconds || 0,
      duration: currentStep.timerSeconds || 0,
    },
    formattedTime: overrides.formattedTime || (currentStep.timerSeconds ? '03:00' : '00:00'),
    isCompleted: overrides.isCompleted || false,
    isFirstStep: stepNumber === 1,
    isLastStep: stepNumber === steps.length,
    hasTimer: !!currentStep.timerSeconds,
    nextStep: () => {},
    prevStep: () => {},
    completeStep: () => {},
    startTimer: () => {},
    pauseTimer: () => {},
    resetTimer: () => {},
    resetRecipe: () => {},
    goToStep: () => {},
    ...overrides,
  }
}

describe('Multi-Recipe Support — StartScreen, Masala Maggi Engine, AR Guidance & HUD', () => {
  test('StartScreen renders both recipe selection cards cleanly with no Phase labels', () => {
    const html = renderToStaticMarkup(React.createElement(StartScreen, { onStart: () => {} }))

    assert.ok(html.includes('AR-Cook'), 'Brand title must render')
    assert.ok(html.includes('Classic French Omelette'), 'Omelette card must render')
    assert.ok(html.includes('Masala Maggi'), 'Masala Maggi card must render')
    assert.ok(html.includes('7 Steps'), 'Omelette step count tag must render')
    assert.ok(html.includes('8 Steps'), 'Maggi step count tag must render')
    assert.ok(!/phase\s*\d/i.test(html), 'StartScreen must not expose user-facing phase labels')
  })

  test('Masala Maggi JSON contains all 8 required cooking steps and valid timers', () => {
    assert.equal(maggiRecipe.id, 'masala-maggi')
    assert.equal(maggiRecipe.steps.length, 8)

    const expectedIds = [
      'position-pan',
      'add-water',
      'boil-water',
      'add-noodles',
      'add-seasoning',
      'stir',
      'cook',
      'serve',
    ]
    assert.deepEqual(
      maggiRecipe.steps.map((s) => s.id),
      expectedIds
    )
    assert.equal(maggiRecipe.steps[2].timerSeconds, 180)
    assert.equal(maggiRecipe.steps[5].id, 'stir')
    assert.equal(maggiRecipe.steps[6].timerSeconds, 120)
  })

  test('RecipeReducer completes full 8-step Masala Maggi workflow', () => {
    let state = createInitialRecipeState(maggiRecipe)
    assert.equal(state.totalSteps, 8)
    assert.equal(state.currentStep.id, 'position-pan')

    // Step 1 -> Step 3 (boil-water, 180s timer)
    state = recipeReducer(state, { type: RECIPE_ACTIONS.NEXT })
    state = recipeReducer(state, { type: RECIPE_ACTIONS.NEXT })
    assert.equal(state.currentStepNumber, 3)
    assert.equal(state.currentStep.id, 'boil-water')
    assert.equal(state.timer.duration, 180)

    // Advance to Step 6 (stir)
    state = recipeReducer(state, { type: RECIPE_ACTIONS.NEXT })
    state = recipeReducer(state, { type: RECIPE_ACTIONS.NEXT })
    state = recipeReducer(state, { type: RECIPE_ACTIONS.NEXT })
    assert.equal(state.currentStepNumber, 6)
    assert.equal(state.currentStep.id, 'stir')

    // Advance through Step 7 & Step 8 to completion
    state = recipeReducer(state, { type: RECIPE_ACTIONS.NEXT })
    assert.equal(state.currentStepNumber, 7)
    assert.equal(state.timer.duration, 120)

    state = recipeReducer(state, { type: RECIPE_ACTIONS.NEXT })
    assert.equal(state.currentStepNumber, 8)
    assert.equal(state.currentStep.id, 'serve')

    state = recipeReducer(state, { type: RECIPE_ACTIONS.NEXT })
    assert.equal(state.isCompleted, true)
    assert.equal(state.progress, 100)
    assert.equal(state.completedSteps.length, 8)
  })

  test('GuidanceManager dynamically builds and switches all 8 Masala Maggi AR steps', () => {
    const gm = new GuidanceManager(maggiRecipe)

    assert.equal(gm.totalSteps, 8)
    assert.equal(gm.rootGroup.children.length, 10) // 1 boundary + 8 steps + 1 completion

    for (let step = 1; step <= 8; step++) {
      gm.setStep(step)
      assert.equal(gm.activeStep, step)
      for (let s = 1; s <= 8; s++) {
        assert.equal(gm.stepGroups[s].visible, s === step)
      }
      assert.doesNotThrow(() => gm.animate(step * 0.5, 0.016))
    }

    // Both timed steps (3: boil-water, 7: cook) support live timer updates
    assert.ok(gm.timerSpritesByStep[3])
    assert.ok(gm.timerSpritesByStep[7])
    assert.doesNotThrow(() => gm.updateStepTimer(3, 95))
    assert.doesNotThrow(() => gm.updateStepTimer(7, 45))

    // Tracking loss & recovery preserves Step 6 (stir)
    gm.setStep(6)
    gm.setTrackingActive(false)
    assert.equal(gm.rootGroup.visible, false)
    gm.setTrackingActive(true)
    assert.equal(gm.rootGroup.visible, true)
    assert.equal(gm.stepGroups[6].visible, true)

    // Completion hides all 8 steps and reveals celebration
    gm.setStep(8, { isCompleted: true })
    assert.equal(gm.completionGroup.visible, true)
    for (let s = 1; s <= 8; s++) {
      assert.equal(gm.stepGroups[s].visible, false)
    }

    gm.dispose()
  })

  test('RecipeHUD adapts step pills, stir module, finish CTA, and completion screen for Masala Maggi', () => {
    // Step 6: stir module active for Maggi
    const stirHtml = renderToStaticMarkup(
      React.createElement(RecipeHUD, {
        recipeEngine: createMockEngine(maggiRecipe, 6),
        stirState: { isActive: true, progress: 0.5, isComplete: false, statusText: 'Stirring detected...', motion: 'STIR', confidence: 0.9, sampleCount: 18 },
        cvEnabled: true,
        cvDebugVisible: true,
      })
    )
    const pillMatches = stirHtml.match(/<button[^>]*class="[^"]*step-pill[^"]*"/g) || []
    assert.equal(pillMatches.length, 8, 'Must render 8 step pills for Masala Maggi')
    assert.ok(stirHtml.includes('id="stir-detection-module"'), 'Stir module must activate on Maggi Step 6')
    assert.ok(stirHtml.includes('STIR IN CIRCLES'), 'Stir header must be recipe-agnostic')
    assert.ok(!stirHtml.includes('STIR THE EGGS'), 'Must not show egg text during Maggi recipe')

    // Step 8: Finish Maggi CTA
    const finalHtml = renderToStaticMarkup(
      React.createElement(RecipeHUD, {
        recipeEngine: createMockEngine(maggiRecipe, 8),
      })
    )
    assert.ok(finalHtml.includes('Finish Maggi'), 'Final button must say Finish Maggi')

    // Completed state
    const doneHtml = renderToStaticMarkup(
      React.createElement(RecipeHUD, {
        recipeEngine: createMockEngine(maggiRecipe, 8, {
          isCompleted: true,
          progress: 100,
          completedSteps: [1, 2, 3, 4, 5, 6, 7, 8],
        }),
        onHome: () => {},
      })
    )
    assert.ok(doneHtml.includes('Recipe Complete!'))
    assert.ok(doneHtml.includes('Masala Maggi'))
    assert.ok(doneHtml.includes('8 / 8 (100%)'))
    assert.ok(doneHtml.includes('~9 min'))

    // Classic Omelette sanity check
    const omeletteDoneHtml = renderToStaticMarkup(
      React.createElement(RecipeHUD, {
        recipeEngine: createMockEngine(omeletteRecipe, 7, {
          isCompleted: true,
          progress: 100,
          completedSteps: [1, 2, 3, 4, 5, 6, 7],
        }),
      })
    )
    assert.ok(omeletteDoneHtml.includes('7 / 7 (100%)'))
    assert.ok(omeletteDoneHtml.includes('Classic French Omelette'))
  })

  test('CookingScreen source contains no user-facing Phase numbers or prototype/testing paths', () => {
    const cookingCode = fs.readFileSync(
      path.join(projectRoot, 'src', 'components', 'CookingScreen.jsx'),
      'utf-8'
    )
    // Strip JS/JSX comments and check JSX strings
    const withoutComments = cookingCode
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
    assert.ok(!/Phase\s*\d/i.test(withoutComments), 'No Phase numbers in rendered code')
    assert.ok(!withoutComments.includes('public/targets/marker.png'), 'No raw repo path in UI')
    assert.ok(!withoutComments.includes('/models/hand_landmarker.task'), 'No raw model path in UI')
    assert.ok(!withoutComments.includes('test anchor'), 'No test anchor text in UI')
    assert.ok(!withoutComments.includes('isStep5Active'), 'No hardcoded Step 5 variable')
  })
})
