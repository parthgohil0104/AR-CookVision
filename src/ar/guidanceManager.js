import * as THREE from 'three'

/**
 * Pan offset coordinates relative to MindAR marker origin (0, 0, 0).
 * Placed safely forward on the counter/stove plane (+Y axis).
 */
export const PAN_OFFSET = {
  x: 0,
  y: 0.45,
  z: 0.01,
}
export const PAN_RADIUS = 0.28

const DEFAULT_OMELETTE_STEPS = [
  { stepNumber: 1, id: 'position-pan', title: 'Position pan', timerSeconds: null },
  { stepNumber: 2, id: 'add-oil', title: 'Add oil', timerSeconds: 30 },
  { stepNumber: 3, id: 'add-eggs', title: 'Add eggs', timerSeconds: null },
  { stepNumber: 4, id: 'add-salt', title: 'Add salt', timerSeconds: null },
  { stepNumber: 5, id: 'stir', title: 'Stir', timerSeconds: 45 },
  { stepNumber: 6, id: 'cook', title: 'Cook', timerSeconds: 60 },
  { stepNumber: 7, id: 'serve', title: 'Serve', timerSeconds: null },
]

function formatSecondsMMSS(seconds, fallback = '01:00') {
  if (typeof seconds !== 'number' || Number.isNaN(seconds)) {
    return fallback
  }
  const clamped = Math.max(0, Math.floor(seconds))
  const m = Math.floor(clamped / 60).toString().padStart(2, '0')
  const s = (clamped % 60).toString().padStart(2, '0')
  return `${m}:${s}`
}

/**
 * GuidanceManager
 *
 * Implements recipe-step-synchronized 3D AR spatial visual guidance
 * for multi-recipe cooking workflows + completion state.
 *
 * Independent of MediaPipe and CV object recognition.
 * Strictly visual cues anchored to MindAR target coordinate system.
 */
export class GuidanceManager {
  constructor(recipe = null) {
    this.recipe = recipe
    this.steps = recipe?.steps?.length ? recipe.steps : DEFAULT_OMELETTE_STEPS
    this.totalSteps = this.steps.length

    this.rootGroup = new THREE.Group()
    this.rootGroup.name = 'GuidanceManagerRoot'

    this.activeStep = 1
    this.isCompleted = false
    this.timerSeconds = null
    this.isTrackingActive = true

    // Sub-groups and animation metadata indexed by stepNumber (1-indexed)
    this.stepGroups = {}
    this.stepAnimations = {}
    this.timerSpritesByStep = {}
    this.completionGroup = null

    // Named references preserved for test compatibility and direct inspection
    this.stirArrow = null
    this.step1Arrow = null
    this.oilDrop = null
    this.oilRipple = null
    this.eggCue = null
    this.saltCue = null
    this.saltArcs = []
    this.flameRings = []
    this.serveArrow = null
    this.step6TimerSprite = null
    this.step6TimerCanvas = null
    this.step6TimerCtx = null
    this.step6TimerTexture = null
    this.completionStar = null

    this.initVisuals()
  }

  /**
   * Initializes all step-specific 3D guidance objects from recipe definition.
   */
  initVisuals() {
    // 1. Shared Marker Reticle (at 0,0,0) indicating tracking anchor
    const markerFrame = this.createMarkerBoundary()
    this.rootGroup.add(markerFrame)

    // 2. Build guidance for each recipe step dynamically
    this.steps.forEach((step, idx) => {
      const stepNumber = step.stepNumber || idx + 1
      const group = this.createGuidanceForStep(step, stepNumber)
      this.stepGroups[stepNumber] = group
      this.rootGroup.add(group)
    })

    // 3. Build completion state guidance
    this.completionGroup = this.createCompletionGuidance()
    this.rootGroup.add(this.completionGroup)

    // Set initial visibility to Step 1
    this.setStep(1, { isCompleted: false })
  }

  /**
   * Maps a recipe step to its corresponding 3D spatial guidance builder,
   * reusing shared AR geometry across recipes.
   */
  createGuidanceForStep(step, stepNumber) {
    const isMaggi = this.recipe?.id === 'masala-maggi'

    switch (step.id) {
      case 'position-pan':
        return this.createStep1PanGuidance(stepNumber)

      case 'add-oil':
        return this.createStep2LiquidGuidance(stepNumber, {
          groupName: 'GuidanceStep2_AddOil',
          color: 0xffb703,
          emissive: 0xffa000,
          borderColor: '#ffb703',
          bgColor: 'rgba(25, 20, 10, 0.85)',
          label: 'ADD 1 TBSP OIL 🧈',
          isDefaultOil: true,
        })

      case 'add-water':
        return this.createStep2LiquidGuidance(stepNumber, {
          groupName: `GuidanceStep${stepNumber}_AddWater`,
          color: 0x38bdf8,
          emissive: 0x0284c7,
          borderColor: '#38bdf8',
          bgColor: 'rgba(10, 22, 35, 0.85)',
          label: 'POUR 1.5 CUPS WATER 💧',
          isDefaultOil: false,
        })

      case 'add-eggs':
        return this.createStep3EggGuidance(stepNumber)

      case 'add-noodles':
        return this.createStepNoodlesGuidance(stepNumber)

      case 'add-salt':
        return this.createStep4SeasoningGuidance(stepNumber, {
          groupName: 'GuidanceStep4_AddSalt',
          shakerColor: 0xf8fafc,
          arcColor: 0xffffff,
          borderColor: '#e2e8f0',
          bgColor: 'rgba(20, 24, 32, 0.85)',
          label: 'SEASON WITH SALT & PEPPER 🧂',
        })

      case 'add-seasoning':
        return this.createStep4SeasoningGuidance(stepNumber, {
          groupName: `GuidanceStep${stepNumber}_AddSeasoning`,
          shakerColor: 0xff6b35,
          arcColor: 0xff9f43,
          borderColor: '#ff6b35',
          bgColor: 'rgba(30, 16, 10, 0.85)',
          label: 'ADD MASALA TASTEMAKER 🌶️',
        })

      case 'stir':
        return this.createStep5StirGuidance(stepNumber, {
          label: isMaggi ? 'STIR NOODLES IN CIRCLES 🥄' : 'STIR GENTLY IN CIRCLES 🥄',
        })

      case 'boil-water':
        return this.createStepCookGuidance(stepNumber, {
          groupName: `GuidanceStep${stepNumber}_BoilWater`,
          labelPrefix: 'ROLLING BOIL 🔥',
          timerSeconds: step.timerSeconds || 180,
          ringColorPrimary: 0x38bdf8,
          ringColorSecondary: 0xff6b35,
        })

      case 'cook':
        return this.createStepCookGuidance(stepNumber, {
          groupName: `GuidanceStep${stepNumber}_Cook`,
          labelPrefix: isMaggi ? 'SIMMER MAGGI 🔥' : 'LOW HEAT SETTING 🔥',
          timerSeconds: step.timerSeconds || 60,
          ringColorPrimary: 0xff6b35,
          ringColorSecondary: 0xff9f43,
        })

      case 'serve':
        return this.createStep7ServeGuidance(stepNumber, {
          label: isMaggi ? 'TRANSFER TO BOWL 🍽️' : 'ROLL & SLIDE ONTO PLATE 🍽️',
        })

      default:
        return this.createGenericStepGuidance(step, stepNumber)
    }
  }

  /**
   * Creates a marker boundary bracket indicating the anchor origin.
   */
  createMarkerBoundary() {
    const group = new THREE.Group()
    group.name = 'MarkerOriginBracket'
    const size = 0.5
    const corner = 0.12

    const mat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      linewidth: 2,
      transparent: true,
      opacity: 0.6,
    })

    const corners = [
      { x: -size, y: -size, dx: corner, dy: corner },
      { x: size, y: -size, dx: -corner, dy: corner },
      { x: size, y: size, dx: -corner, dy: -corner },
      { x: -size, y: size, dx: corner, dy: -corner },
    ]

    corners.forEach((c) => {
      const pts = [
        new THREE.Vector3(c.x, c.y + c.dy, 0.005),
        new THREE.Vector3(c.x, c.y, 0.005),
        new THREE.Vector3(c.x + c.dx, c.y, 0.005),
      ]
      const geo = new THREE.BufferGeometry().setFromPoints(pts)
      group.add(new THREE.Line(geo, mat))
    })

    // Small label near marker
    const originLabel = this.createCanvasSprite('AR ANCHOR', {
      textColor: '#38bdf8',
      bgColor: 'rgba(10, 15, 26, 0.75)',
      width: 256,
      height: 70,
      fontSize: 22,
    })
    originLabel.position.set(0, -0.42, 0.04)
    originLabel.scale.set(0.35, 0.10, 1)
    group.add(originLabel)

    return group
  }

  /**
   * Helper to create a base pan outline ring at PAN_OFFSET.
   */
  createPanOutline(color = 0xffffff, opacity = 0.5) {
    const group = new THREE.Group()

    // Outer pan rim
    const rimGeo = new THREE.RingGeometry(PAN_RADIUS - 0.015, PAN_RADIUS, 48)
    const rimMat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity,
    })
    const rim = new THREE.Mesh(rimGeo, rimMat)
    rim.position.set(PAN_OFFSET.x, PAN_OFFSET.y, PAN_OFFSET.z)
    group.add(rim)

    // Inner subtle cooking floor disc
    const floorGeo = new THREE.CircleGeometry(PAN_RADIUS - 0.015, 32)
    const floorMat = new THREE.MeshBasicMaterial({
      color: 0x111827,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    })
    const floor = new THREE.Mesh(floorGeo, floorMat)
    floor.position.set(PAN_OFFSET.x, PAN_OFFSET.y, PAN_OFFSET.z - 0.001)
    group.add(floor)

    // Pan handle outline (pointing toward marker)
    const handlePts = [
      new THREE.Vector3(PAN_OFFSET.x - 0.03, PAN_OFFSET.y - PAN_RADIUS, PAN_OFFSET.z),
      new THREE.Vector3(PAN_OFFSET.x - 0.02, PAN_OFFSET.y - PAN_RADIUS - 0.15, PAN_OFFSET.z),
      new THREE.Vector3(PAN_OFFSET.x + 0.02, PAN_OFFSET.y - PAN_RADIUS - 0.15, PAN_OFFSET.z),
      new THREE.Vector3(PAN_OFFSET.x + 0.03, PAN_OFFSET.y - PAN_RADIUS, PAN_OFFSET.z),
    ]
    const handleGeo = new THREE.BufferGeometry().setFromPoints(handlePts)
    const handleMat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: opacity * 0.8,
    })
    group.add(new THREE.Line(handleGeo, handleMat))

    return group
  }

  /**
   * STEP — Position Pan
   * Targets pan placement area with ring, crosshair, and directional guide arrow.
   */
  createStep1PanGuidance(stepNumber = 1) {
    const group = new THREE.Group()
    group.name = 'GuidanceStep1_PositionPan'

    const panTarget = this.createPanOutline(0x00f5d4, 0.85)
    group.add(panTarget)

    // Inner targeting crosshair
    const crosshairPts = [
      new THREE.Vector3(PAN_OFFSET.x - 0.08, PAN_OFFSET.y, PAN_OFFSET.z + 0.002),
      new THREE.Vector3(PAN_OFFSET.x + 0.08, PAN_OFFSET.y, PAN_OFFSET.z + 0.002),
      new THREE.Vector3(PAN_OFFSET.x, PAN_OFFSET.y - 0.08, PAN_OFFSET.z + 0.002),
      new THREE.Vector3(PAN_OFFSET.x, PAN_OFFSET.y + 0.08, PAN_OFFSET.z + 0.002),
    ]
    const crossGeo = new THREE.BufferGeometry().setFromPoints(crosshairPts)
    const crossMat = new THREE.LineBasicMaterial({ color: 0x00f5d4, transparent: true, opacity: 0.9 })
    group.add(new THREE.LineSegments(crossGeo, crossMat))

    // Directional guide arrow from marker toward pan
    const arrowGroup = new THREE.Group()
    const arrowShaftPts = [
      new THREE.Vector3(0, 0.12, 0.02),
      new THREE.Vector3(0, 0.32, 0.02),
    ]
    const shaftGeo = new THREE.BufferGeometry().setFromPoints(arrowShaftPts)
    const shaftMat = new THREE.LineBasicMaterial({ color: 0x00f5d4, linewidth: 3 })
    arrowGroup.add(new THREE.Line(shaftGeo, shaftMat))

    const headGeo = new THREE.ConeGeometry(0.04, 0.08, 16)
    headGeo.rotateZ(-Math.PI / 2)
    const headMat = new THREE.MeshBasicMaterial({ color: 0x00f5d4 })
    const arrowHead = new THREE.Mesh(headGeo, headMat)
    arrowHead.position.set(0, 0.34, 0.02)
    arrowHead.rotation.z = Math.PI / 2
    arrowGroup.add(arrowHead)

    this.step1Arrow = arrowGroup
    group.add(arrowGroup)
    this.stepAnimations[stepNumber] = { type: 'position-pan', arrow: arrowGroup }

    const label = this.createCanvasSprite('POSITION PAN HERE 🍳', {
      textColor: '#ffffff',
      borderColor: '#00f5d4',
      bgColor: 'rgba(10, 20, 30, 0.85)',
    })
    label.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.22)
    label.scale.set(0.55, 0.16, 1)
    group.add(label)

    return group
  }

  /**
   * STEP — Add Liquid (Oil or Water)
   * Droplet 3D cue with downward directional arrow and coating ripple.
   */
  createStep2LiquidGuidance(stepNumber, {
    groupName,
    color,
    emissive,
    borderColor,
    bgColor,
    label,
    isDefaultOil = true,
  }) {
    const group = new THREE.Group()
    group.name = groupName

    group.add(this.createPanOutline(color, 0.6))

    const dropGroup = new THREE.Group()
    const sphereGeo = new THREE.SphereGeometry(0.045, 16, 16)
    const dropMat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.2,
      metalness: 0.1,
      emissive,
      emissiveIntensity: 0.3,
    })
    const dropSphere = new THREE.Mesh(sphereGeo, dropMat)
    dropGroup.add(dropSphere)

    const coneGeo = new THREE.ConeGeometry(0.045, 0.08, 16)
    coneGeo.rotateX(Math.PI / 2)
    const dropCone = new THREE.Mesh(coneGeo, dropMat)
    dropCone.position.set(0, 0, 0.04)
    dropGroup.add(dropCone)

    dropGroup.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.16)
    if (isDefaultOil) {
      this.oilDrop = dropGroup
    }
    group.add(dropGroup)

    const downArrow = this.createDownwardArrow(color)
    downArrow.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.07)
    group.add(downArrow)

    const rippleGeo = new THREE.RingGeometry(0.08, 0.14, 32)
    const rippleMat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    })
    const ripple = new THREE.Mesh(rippleGeo, rippleMat)
    ripple.position.set(PAN_OFFSET.x, PAN_OFFSET.y, PAN_OFFSET.z + 0.002)
    if (isDefaultOil) {
      this.oilRipple = ripple
    }
    group.add(ripple)

    this.stepAnimations[stepNumber] = { type: 'liquid', drop: dropGroup, ripple }

    const labelSprite = this.createCanvasSprite(label, {
      textColor: '#ffffff',
      borderColor,
      bgColor,
    })
    labelSprite.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.28)
    labelSprite.scale.set(0.60, 0.16, 1)
    group.add(labelSprite)

    return group
  }

  /**
   * STEP — Add Eggs
   * Egg ingredient 3D visual cue and pour guide toward cooking area.
   */
  createStep3EggGuidance(stepNumber = 3) {
    const group = new THREE.Group()
    group.name = 'GuidanceStep3_AddEggs'

    group.add(this.createPanOutline(0xffe066, 0.6))

    const eggGroup = new THREE.Group()

    const yolkGeo = new THREE.SphereGeometry(0.04, 16, 16)
    const yolkMat = new THREE.MeshStandardMaterial({
      color: 0xff9f1c,
      roughness: 0.3,
      emissive: 0xff8c00,
      emissiveIntensity: 0.3,
    })
    const yolk = new THREE.Mesh(yolkGeo, yolkMat)
    yolk.position.set(0, 0, 0.02)
    eggGroup.add(yolk)

    const whiteGeo = new THREE.RingGeometry(0.035, 0.09, 24)
    const whiteMat = new THREE.MeshBasicMaterial({
      color: 0xfef9c3,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    })
    eggGroup.add(new THREE.Mesh(whiteGeo, whiteMat))

    eggGroup.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.16)
    this.eggCue = eggGroup
    group.add(eggGroup)
    this.stepAnimations[stepNumber] = { type: 'ingredient', cue: eggGroup }

    const downArrow = this.createDownwardArrow(0xff9f1c)
    downArrow.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.07)
    group.add(downArrow)

    const layerGeo = new THREE.CircleGeometry(0.20, 32)
    const layerMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    })
    const eggLayer = new THREE.Mesh(layerGeo, layerMat)
    eggLayer.position.set(PAN_OFFSET.x, PAN_OFFSET.y, PAN_OFFSET.z + 0.002)
    group.add(eggLayer)

    const label = this.createCanvasSprite('POUR WHISKED EGGS 🥚', {
      textColor: '#ffffff',
      borderColor: '#ff9f1c',
      bgColor: 'rgba(25, 20, 10, 0.85)',
    })
    label.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.28)
    label.scale.set(0.60, 0.16, 1)
    group.add(label)

    return group
  }

  /**
   * STEP — Add Noodles (Maggi)
   * Reuses pan outline, downward pour arrow, and noodle block/ring cue.
   */
  createStepNoodlesGuidance(stepNumber) {
    const group = new THREE.Group()
    group.name = `GuidanceStep${stepNumber}_AddNoodles`

    group.add(this.createPanOutline(0xfbbf24, 0.65))

    const noodleGroup = new THREE.Group()
    const cakeGeo = new THREE.TorusGeometry(0.06, 0.022, 12, 24)
    const cakeMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      roughness: 0.45,
      emissive: 0xd97706,
      emissiveIntensity: 0.25,
    })
    noodleGroup.add(new THREE.Mesh(cakeGeo, cakeMat))

    const innerGeo = new THREE.TorusGeometry(0.032, 0.015, 10, 20)
    const innerRing = new THREE.Mesh(innerGeo, cakeMat)
    innerRing.position.set(0, 0, 0.012)
    noodleGroup.add(innerRing)

    noodleGroup.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.16)
    group.add(noodleGroup)
    this.stepAnimations[stepNumber] = { type: 'ingredient', cue: noodleGroup }

    const downArrow = this.createDownwardArrow(0xfbbf24)
    downArrow.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.07)
    group.add(downArrow)

    const waterLayerGeo = new THREE.CircleGeometry(0.20, 32)
    const waterLayerMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
    })
    const waterLayer = new THREE.Mesh(waterLayerGeo, waterLayerMat)
    waterLayer.position.set(PAN_OFFSET.x, PAN_OFFSET.y, PAN_OFFSET.z + 0.002)
    group.add(waterLayer)

    const label = this.createCanvasSprite('ADD NOODLE CAKE 🍜', {
      textColor: '#ffffff',
      borderColor: '#fbbf24',
      bgColor: 'rgba(28, 22, 8, 0.85)',
    })
    label.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.28)
    label.scale.set(0.60, 0.16, 1)
    group.add(label)

    return group
  }

  /**
   * STEP — Add Seasoning (Salt or Masala Tastemaker)
   */
  createStep4SeasoningGuidance(stepNumber, {
    groupName,
    shakerColor,
    arcColor,
    borderColor,
    bgColor,
    label,
  }) {
    const group = new THREE.Group()
    group.name = groupName

    group.add(this.createPanOutline(arcColor, 0.6))

    const shakerGroup = new THREE.Group()
    const bodyGeo = new THREE.CylinderGeometry(0.035, 0.04, 0.08, 12)
    bodyGeo.rotateX(Math.PI / 4)
    const bodyMat = new THREE.MeshStandardMaterial({
      color: shakerColor,
      roughness: 0.15,
      metalness: 0.65,
      transparent: true,
      opacity: 0.88,
    })
    shakerGroup.add(new THREE.Mesh(bodyGeo, bodyMat))

    shakerGroup.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.18)
    this.saltCue = shakerGroup
    group.add(shakerGroup)
    this.stepAnimations[stepNumber] = { type: 'seasoning', cue: shakerGroup }

    const arcRadius = 0.15
    const arcs = []
    for (let i = 0; i < 4; i++) {
      const angle = (i * Math.PI) / 2
      const arcGeo = new THREE.RingGeometry(arcRadius - 0.01, arcRadius + 0.01, 16, 1, angle - 0.3, 0.6)
      const arcMat = new THREE.MeshBasicMaterial({
        color: arcColor,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.65,
      })
      const arc = new THREE.Mesh(arcGeo, arcMat)
      arc.position.set(PAN_OFFSET.x, PAN_OFFSET.y, PAN_OFFSET.z + 0.003)
      arcs.push(arc)
      group.add(arc)
    }
    this.saltArcs = arcs

    const labelSprite = this.createCanvasSprite(label, {
      textColor: '#ffffff',
      borderColor,
      bgColor,
    })
    labelSprite.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.28)
    labelSprite.scale.set(0.65, 0.16, 1)
    group.add(labelSprite)

    return group
  }

  /**
   * STEP — Stir
   * Animated circular stirring arrow indicating continuous circular movement.
   */
  createStep5StirGuidance(stepNumber = 5, { label = 'STIR GENTLY IN CIRCLES 🥄' } = {}) {
    const group = new THREE.Group()
    group.name = 'GuidanceStep5_Stir'

    group.add(this.createPanOutline(0x38bdf8, 0.6))

    const stirGroup = new THREE.Group()
    stirGroup.position.set(PAN_OFFSET.x, PAN_OFFSET.y, PAN_OFFSET.z + 0.02)

    const arcGeo = new THREE.RingGeometry(0.13, 0.16, 32, 1, 0, Math.PI * 1.5)
    const arcMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    })
    stirGroup.add(new THREE.Mesh(arcGeo, arcMat))

    const headGeo = new THREE.ConeGeometry(0.035, 0.06, 12)
    const headMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    const headMesh = new THREE.Mesh(headGeo, headMat)
    headMesh.position.set(0, -0.145, 0)
    headMesh.rotation.z = Math.PI
    stirGroup.add(headMesh)

    this.stirArrow = stirGroup
    group.add(stirGroup)
    this.stepAnimations[stepNumber] = { type: 'stir', stirArrow: stirGroup }

    const labelSprite = this.createCanvasSprite(label, {
      textColor: '#ffffff',
      borderColor: '#38bdf8',
      bgColor: 'rgba(10, 25, 35, 0.85)',
    })
    labelSprite.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.28)
    labelSprite.scale.set(0.62, 0.16, 1)
    group.add(labelSprite)

    return group
  }

  /**
   * STEP — Cook / Boil (Thermal rings + live timer billboard)
   */
  createStepCookGuidance(stepNumber, {
    groupName = 'GuidanceStep6_Cook',
    labelPrefix = 'LOW HEAT SETTING 🔥',
    timerSeconds = 60,
    ringColorPrimary = 0xff6b35,
    ringColorSecondary = 0xff9f43,
  } = {}) {
    const group = new THREE.Group()
    group.name = groupName

    group.add(this.createPanOutline(ringColorPrimary, 0.65))

    const rings = []
    const innerFlameGeo = new THREE.RingGeometry(PAN_RADIUS * 0.7, PAN_RADIUS * 0.85, 32)
    const innerFlameMat = new THREE.MeshBasicMaterial({
      color: ringColorPrimary,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
    })
    const innerFlame = new THREE.Mesh(innerFlameGeo, innerFlameMat)
    innerFlame.position.set(PAN_OFFSET.x, PAN_OFFSET.y, PAN_OFFSET.z + 0.003)
    rings.push(innerFlame)
    group.add(innerFlame)

    const outerFlameGeo = new THREE.RingGeometry(PAN_RADIUS * 0.95, PAN_RADIUS * 1.15, 32)
    const outerFlameMat = new THREE.MeshBasicMaterial({
      color: ringColorSecondary,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
    })
    const outerFlame = new THREE.Mesh(outerFlameGeo, outerFlameMat)
    outerFlame.position.set(PAN_OFFSET.x, PAN_OFFSET.y, PAN_OFFSET.z + 0.002)
    rings.push(outerFlame)
    group.add(outerFlame)

    this.flameRings = rings
    this.stepAnimations[stepNumber] = { type: 'cook', flameRings: rings }

    const defaultTimeStr = formatSecondsMMSS(timerSeconds, '01:00')
    const timerData = this.createDynamicTimerSprite(`${labelPrefix} ${defaultTimeStr}`)
    timerData.sprite.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.28)
    timerData.sprite.scale.set(0.62, 0.16, 1)
    group.add(timerData.sprite)

    this.timerSpritesByStep[stepNumber] = {
      ...timerData,
      labelPrefix,
      defaultTimeStr,
    }

    // Preserve step 6 references for unit test compatibility
    if (stepNumber === 6 || !this.step6TimerSprite) {
      this.step6TimerSprite = timerData.sprite
      this.step6TimerCanvas = timerData.canvas
      this.step6TimerCtx = timerData.ctx
      this.step6TimerTexture = timerData.texture
    }

    return group
  }

  /**
   * STEP — Serve
   * Plate/bowl target and directional transfer arrow.
   */
  createStep7ServeGuidance(stepNumber = 7, { label = 'ROLL & SLIDE ONTO PLATE 🍽️' } = {}) {
    const group = new THREE.Group()
    group.name = 'GuidanceStep7_Serve'

    group.add(this.createPanOutline(0x2ecc71, 0.6))

    const plateOffset = {
      x: PAN_OFFSET.x + 0.42,
      y: PAN_OFFSET.y,
      z: PAN_OFFSET.z,
    }
    const plateRimGeo = new THREE.RingGeometry(0.18, 0.20, 36)
    const plateMat = new THREE.MeshBasicMaterial({
      color: 0x2ecc71,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    })
    const plateRim = new THREE.Mesh(plateRimGeo, plateMat)
    plateRim.position.set(plateOffset.x, plateOffset.y, plateOffset.z)
    group.add(plateRim)

    const plateInnerGeo = new THREE.CircleGeometry(0.18, 24)
    const plateInnerMat = new THREE.MeshBasicMaterial({
      color: 0x14532d,
      transparent: true,
      opacity: 0.3,
      side: THREE.DoubleSide,
    })
    const plateInner = new THREE.Mesh(plateInnerGeo, plateInnerMat)
    plateInner.position.set(plateOffset.x, plateOffset.y, plateOffset.z - 0.001)
    group.add(plateInner)

    const arrowGroup = new THREE.Group()
    const arrowPts = [
      new THREE.Vector3(PAN_OFFSET.x + 0.08, PAN_OFFSET.y, 0.03),
      new THREE.Vector3(plateOffset.x - 0.08, plateOffset.y, 0.03),
    ]
    const arrowGeo = new THREE.BufferGeometry().setFromPoints(arrowPts)
    const arrowMat = new THREE.LineBasicMaterial({ color: 0x2ecc71, linewidth: 3 })
    arrowGroup.add(new THREE.Line(arrowGeo, arrowMat))

    const coneGeo = new THREE.ConeGeometry(0.035, 0.07, 16)
    coneGeo.rotateZ(-Math.PI / 2)
    const coneMat = new THREE.MeshBasicMaterial({ color: 0x2ecc71 })
    const cone = new THREE.Mesh(coneGeo, coneMat)
    cone.position.set(plateOffset.x - 0.06, plateOffset.y, 0.03)
    arrowGroup.add(cone)

    this.serveArrow = arrowGroup
    group.add(arrowGroup)
    this.stepAnimations[stepNumber] = { type: 'serve', serveArrow: arrowGroup }

    const labelSprite = this.createCanvasSprite(label, {
      textColor: '#ffffff',
      borderColor: '#2ecc71',
      bgColor: 'rgba(10, 30, 20, 0.85)',
    })
    labelSprite.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.28)
    labelSprite.scale.set(0.65, 0.16, 1)
    group.add(labelSprite)

    return group
  }

  /**
   * Generic fallback guidance for any unmapped step ID.
   */
  createGenericStepGuidance(step, stepNumber) {
    const group = new THREE.Group()
    group.name = `GuidanceStep${stepNumber}_${step.id || 'Step'}`
    group.add(this.createPanOutline(0x38bdf8, 0.6))

    const labelText = `${(step.title || `Step ${stepNumber}`).toUpperCase()} ${step.icon || '🍳'}`
    const labelSprite = this.createCanvasSprite(labelText, {
      textColor: '#ffffff',
      borderColor: '#38bdf8',
      bgColor: 'rgba(10, 18, 30, 0.85)',
    })
    labelSprite.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.25)
    labelSprite.scale.set(0.60, 0.16, 1)
    group.add(labelSprite)

    return group
  }

  /**
   * RECIPE COMPLETION CELEBRATION GUIDANCE
   */
  createCompletionGuidance() {
    const group = new THREE.Group()
    group.name = 'GuidanceCompletion_Celebration'

    const ring1Geo = new THREE.RingGeometry(PAN_RADIUS * 0.9, PAN_RADIUS * 0.95, 48)
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffd700,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    })
    const ring1 = new THREE.Mesh(ring1Geo, ringMat)
    ring1.position.set(PAN_OFFSET.x, PAN_OFFSET.y, PAN_OFFSET.z + 0.005)
    group.add(ring1)

    const ring2Geo = new THREE.RingGeometry(PAN_RADIUS * 1.05, PAN_RADIUS * 1.08, 48)
    const ring2 = new THREE.Mesh(ring2Geo, ringMat)
    ring2.position.set(PAN_OFFSET.x, PAN_OFFSET.y, PAN_OFFSET.z + 0.005)
    group.add(ring2)

    const starGeo = new THREE.OctahedronGeometry(0.08, 0)
    const starMat = new THREE.MeshStandardMaterial({
      color: 0xffd700,
      metalness: 0.8,
      roughness: 0.2,
      emissive: 0xffaa00,
      emissiveIntensity: 0.4,
    })
    const star = new THREE.Mesh(starGeo, starMat)
    star.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.15)
    this.completionStar = star
    group.add(star)

    const dishWord = this.recipe?.id === 'masala-maggi'
      ? 'MAGGI READY'
      : this.recipe?.title
        ? `${this.recipe.title.split(' ').pop().toUpperCase()} READY`
        : 'OMELETTE READY'

    const label = this.createCanvasSprite(`BON APPÉTIT! 🎉 ${dishWord}`, {
      textColor: '#ffd700',
      borderColor: '#ffd700',
      bgColor: 'rgba(25, 20, 5, 0.9)',
      fontSize: 26,
    })
    label.position.set(PAN_OFFSET.x, PAN_OFFSET.y, 0.30)
    label.scale.set(0.70, 0.18, 1)
    group.add(label)

    return group
  }

  /**
   * Helper to create a downward pointing 3D arrow.
   */
  createDownwardArrow(color) {
    const group = new THREE.Group()
    const shaftPts = [
      new THREE.Vector3(0, 0, 0.08),
      new THREE.Vector3(0, 0, 0.02),
    ]
    const shaftGeo = new THREE.BufferGeometry().setFromPoints(shaftPts)
    const shaftMat = new THREE.LineBasicMaterial({ color, linewidth: 2 })
    group.add(new THREE.Line(shaftGeo, shaftMat))

    const coneGeo = new THREE.ConeGeometry(0.03, 0.05, 12)
    coneGeo.rotateX(-Math.PI / 2)
    const coneMat = new THREE.MeshBasicMaterial({ color })
    const cone = new THREE.Mesh(coneGeo, coneMat)
    cone.position.set(0, 0, 0.01)
    group.add(cone)

    return group
  }

  /**
   * Creates a static 2D Canvas Billboard Sprite.
   */
  createCanvasSprite(text, {
    textColor = '#ffffff',
    borderColor = '#00f5d4',
    bgColor = 'rgba(10, 15, 26, 0.85)',
    width = 512,
    height = 130,
    fontSize = 28,
  } = {}) {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')

    ctx.fillStyle = bgColor
    ctx.strokeStyle = borderColor
    ctx.lineWidth = 5
    this.drawRoundedRect(ctx, 8, 8, width - 16, height - 16, 24)
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = textColor
    ctx.font = `bold ${fontSize}px "Inter", -apple-system, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, width / 2, height / 2)

    const texture = new THREE.CanvasTexture(canvas)
    const mat = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
    })
    return new THREE.Sprite(mat)
  }

  /**
   * Creates a dynamic canvas sprite for live countdown timers.
   */
  createDynamicTimerSprite(initialText = 'LOW HEAT SETTING 🔥 01:00') {
    const width = 512
    const height = 130
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')

    this.renderTimerSpriteContent(ctx, width, height, initialText)

    const texture = new THREE.CanvasTexture(canvas)
    const mat = new THREE.SpriteMaterial({
      map: texture,
      transparent: true,
      depthTest: false,
    })
    const sprite = new THREE.Sprite(mat)
    return { sprite, canvas, ctx, texture }
  }

  renderTimerSpriteContent(ctx, width, height, text) {
    ctx.clearRect(0, 0, width, height)
    ctx.fillStyle = 'rgba(25, 12, 5, 0.88)'
    ctx.strokeStyle = '#ff6b35'
    ctx.lineWidth = 5
    this.drawRoundedRect(ctx, 8, 8, width - 16, height - 16, 24)
    ctx.fill()
    ctx.stroke()

    ctx.fillStyle = '#ff9f43'
    ctx.font = 'bold 26px "Inter", -apple-system, sans-serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, width / 2, height / 2)
  }

  drawRoundedRect(ctx, x, y, width, height, radius) {
    ctx.beginPath()
    ctx.moveTo(x + radius, y)
    ctx.lineTo(x + width - radius, y)
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius)
    ctx.lineTo(x + width, y + height - radius)
    ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height)
    ctx.lineTo(x + radius, y + height)
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius)
    ctx.lineTo(x, y + radius)
    ctx.quadraticCurveTo(x, y, x + radius, y)
    ctx.closePath()
  }

  /**
   * Sets tracking active status.
   * Pauses / suspends spatial guidance rendering and animation when tracking is lost.
   */
  setTrackingActive(isActive) {
    this.isTrackingActive = Boolean(isActive)
    if (this.rootGroup) {
      this.rootGroup.visible = this.isTrackingActive
    }
  }

  /**
   * Sets the active recipe step and updates visibility.
   * Guarantees strictly ONE step (or completion) is visible at any given moment.
   */
  setStep(stepNumber, { isCompleted = false, timerSeconds = null } = {}) {
    this.activeStep = stepNumber
    this.isCompleted = isCompleted
    this.timerSeconds = timerSeconds

    if (this.rootGroup) {
      this.rootGroup.visible = this.isTrackingActive
    }

    const stepKeys = Object.keys(this.stepGroups)

    if (isCompleted) {
      stepKeys.forEach((key) => {
        if (this.stepGroups[key]) {
          this.stepGroups[key].visible = false
        }
      })
      if (this.completionGroup) {
        this.completionGroup.visible = true
      }
      return
    }

    if (this.completionGroup) {
      this.completionGroup.visible = false
    }

    stepKeys.forEach((key) => {
      if (this.stepGroups[key]) {
        this.stepGroups[key].visible = Number(key) === stepNumber
      }
    })

    // Update live timer sprite for any timed step
    if (this.timerSpritesByStep[stepNumber]) {
      this.updateStepTimer(stepNumber, timerSeconds)
    }
  }

  /**
   * Updates timer billboard text for any timed step.
   */
  updateStepTimer(stepNumber, seconds) {
    const entry = this.timerSpritesByStep[stepNumber]
    if (!entry || !entry.ctx || !entry.texture) return

    const timeStr = formatSecondsMMSS(seconds, entry.defaultTimeStr)
    this.renderTimerSpriteContent(
      entry.ctx,
      entry.canvas.width,
      entry.canvas.height,
      `${entry.labelPrefix} ${timeStr}`
    )
    entry.texture.needsUpdate = true
  }

  /**
   * Backward-compatible helper for Step 6 live timer update.
   */
  updateStep6Timer(seconds) {
    if (this.timerSpritesByStep[6]) {
      this.updateStepTimer(6, seconds)
      return
    }
    if (!this.step6TimerCtx || !this.step6TimerTexture) return

    const timeStr = formatSecondsMMSS(seconds, '01:00')
    this.renderTimerSpriteContent(
      this.step6TimerCtx,
      this.step6TimerCanvas.width,
      this.step6TimerCanvas.height,
      `LOW HEAT SETTING 🔥 ${timeStr}`
    )
    this.step6TimerTexture.needsUpdate = true
  }

  /**
   * Animates active 3D guidance visuals per frame.
   */
  animate(elapsedTime, delta = 0.016) {
    if (!this.isTrackingActive) return

    if (this.isCompleted) {
      if (this.completionStar) {
        this.completionStar.rotation.z += 0.02
        this.completionStar.rotation.y += 0.015
      }
      return
    }

    const anim = this.stepAnimations[this.activeStep]
    if (!anim) return

    switch (anim.type) {
      case 'position-pan':
        if (anim.arrow) {
          anim.arrow.position.y = Math.sin(elapsedTime * 3) * 0.015
        }
        break

      case 'liquid':
        if (anim.drop) {
          anim.drop.position.z = 0.16 + Math.sin(elapsedTime * 2.5) * 0.015
        }
        if (anim.ripple) {
          const s = 1.0 + Math.sin(elapsedTime * 2) * 0.15
          anim.ripple.scale.set(s, s, 1)
        }
        break

      case 'ingredient':
        if (anim.cue) {
          anim.cue.position.z = 0.16 + Math.sin(elapsedTime * 2.2) * 0.012
        }
        break

      case 'seasoning':
        if (anim.cue) {
          anim.cue.rotation.z = Math.sin(elapsedTime * 4) * 0.1
        }
        break

      case 'stir':
        if (anim.stirArrow) {
          anim.stirArrow.rotation.z -= delta * 3.2
        }
        break

      case 'cook':
        if (anim.flameRings) {
          anim.flameRings.forEach((ring, idx) => {
            const factor = Math.sin(elapsedTime * 3 + idx * 1.5) * 0.08
            ring.scale.set(1 + factor, 1 + factor, 1)
          })
        }
        break

      case 'serve':
        if (anim.serveArrow) {
          anim.serveArrow.position.x = Math.sin(elapsedTime * 2.5) * 0.02
        }
        break
    }
  }

  /**
   * Cleanly disposes Three.js geometries, materials, and textures.
   */
  dispose() {
    this.rootGroup.traverse((obj) => {
      if (obj.geometry) {
        obj.geometry.dispose()
      }
      if (obj.material) {
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => {
            if (m.map) m.map.dispose()
            m.dispose()
          })
        } else {
          if (obj.material.map) obj.material.map.dispose()
          obj.material.dispose()
        }
      }
    })
  }
}
