import type {
  PetAbilityDefinition,
  PetAbilityEffectKind,
  PetAdminMissionDef,
  PetCatalogItem,
  PetGiftCatalogItem,
  PetHouseCatalogItem,
  PetHouseRoomCategory,
  PetLevelRewardDefinition,
  PetMiniGameAdminDef,
  PetMiniGameId,
  PetMysteryBoxDef,
  PetMysteryRewardTier,
  PetPersonalityDef,
  PetPersonalityId,
  PetRaceAdminConfig,
  PetRarity,
  PetSpeechBubbleEntry,
  PetSpeechLanguage,
  PetUniverseAccessoryItem,
  PetUniverseConfig,
} from '../types.ts';

export const PET_RARITY_META: Record<
  PetRarity,
  { color: string; bg: string; border: string; valueMultiplier: number }
> = {
  Common: {
    color: 'text-slate-300',
    bg: 'bg-slate-500/15',
    border: 'border-slate-500/35',
    valueMultiplier: 1,
  },
  Uncommon: {
    color: 'text-[#25D366]',
    bg: 'bg-[#25D366]/15',
    border: 'border-[#25D366]/35',
    valueMultiplier: 1.5,
  },
  Rare: {
    color: 'text-sky-300',
    bg: 'bg-sky-500/15',
    border: 'border-sky-400/35',
    valueMultiplier: 2.5,
  },
  Epic: {
    color: 'text-purple-300',
    bg: 'bg-purple-500/15',
    border: 'border-purple-400/40',
    valueMultiplier: 4,
  },
  Legendary: {
    color: 'text-amber-300',
    bg: 'bg-amber-500/15',
    border: 'border-amber-400/45',
    valueMultiplier: 8,
  },
  Mythical: {
    color: 'text-rose-300',
    bg: 'bg-rose-500/15',
    border: 'border-rose-400/45',
    valueMultiplier: 14,
  },
  Secret: {
    color: 'text-cyan-300',
    bg: 'bg-cyan-500/15',
    border: 'border-cyan-400/50',
    valueMultiplier: 25,
  },
};

interface TierSeed {
  passive: [string, string, PetAbilityEffectKind, number, number];
  active: [string, string, PetAbilityEffectKind, number, number, number];
  special: [string, string, PetAbilityEffectKind, number, number, number];
  exclusive: [string, string, PetAbilityEffectKind, number, number, number];
  evolution: [string, string, PetAbilityEffectKind, number, number];
}

function makeFiveAbilities(petId: string, emoji: string, seed: TierSeed): PetAbilityDefinition[] {
  return [
    {
      id: `${petId}_passive`,
      petCatalogId: petId,
      name: seed.passive[0],
      description: seed.passive[1],
      abilityType: 'passive',
      emoji,
      unlockLevel: 1,
      cooldownSec: 0,
      upgradeCostXp: 40,
      maxUpgradeLevel: 5,
      effectConfig: {
        kind: seed.passive[2],
        baseValue: seed.passive[3],
        perUpgradeValue: 2,
      },
      maxEffectLimit: seed.passive[4],
      enabled: true,
    },
    {
      id: `${petId}_active`,
      petCatalogId: petId,
      name: seed.active[0],
      description: seed.active[1],
      abilityType: 'active',
      emoji: '⚡',
      unlockLevel: 3,
      cooldownSec: seed.active[5],
      upgradeCostXp: 65,
      maxUpgradeLevel: 5,
      effectConfig: {
        kind: seed.active[2],
        baseValue: seed.active[3],
        perUpgradeValue: 2,
        durationSec: 600,
      },
      maxEffectLimit: seed.active[4],
      enabled: true,
    },
    {
      id: `${petId}_special`,
      petCatalogId: petId,
      name: seed.special[0],
      description: seed.special[1],
      abilityType: 'special',
      emoji: '✨',
      unlockLevel: 8,
      cooldownSec: seed.special[5],
      upgradeCostXp: 110,
      maxUpgradeLevel: 5,
      effectConfig: {
        kind: seed.special[2],
        baseValue: seed.special[3],
        perUpgradeValue: 3,
        durationSec: 900,
      },
      maxEffectLimit: seed.special[4],
      evolutionRequirement: 'advanced',
      enabled: true,
    },
    {
      id: `${petId}_exclusive`,
      petCatalogId: petId,
      name: seed.exclusive[0],
      description: seed.exclusive[1],
      abilityType: 'exclusive',
      emoji: '💎',
      unlockLevel: 15,
      cooldownSec: seed.exclusive[5],
      upgradeCostXp: 180,
      maxUpgradeLevel: 5,
      effectConfig: {
        kind: seed.exclusive[2],
        baseValue: seed.exclusive[3],
        perUpgradeValue: 3,
        durationSec: 1200,
      },
      maxEffectLimit: seed.exclusive[4],
      evolutionRequirement: 'elite',
      enabled: true,
    },
    {
      id: `${petId}_evolution`,
      petCatalogId: petId,
      name: seed.evolution[0],
      description: seed.evolution[1],
      abilityType: 'evolution',
      emoji: '👑',
      unlockLevel: 26,
      cooldownSec: 0,
      upgradeCostXp: 260,
      maxUpgradeLevel: 5,
      effectConfig: {
        kind: seed.evolution[2],
        baseValue: seed.evolution[3],
        perUpgradeValue: 4,
      },
      maxEffectLimit: seed.evolution[4],
      evolutionRequirement: 'elite',
      enabled: true,
    },
  ];
}

const RAW_PET_CATALOG: PetCatalogItem[] = [
  {
    id: 'cat_mochi',
    name: 'Mochi Kitty',
    species: 'cat',
    categoryGroup: 'Cats',
    rarity: 'Common',
    description: 'Gentle purring kitten who loves sunny window naps and cozy chat sessions.',
    emoji: '🐱',
    animationStyle: 'cute',
    priceCoins: 0,
    allowXpPurchase: true,
    priceXp: 0,
    collectionValue: 50,
    requiredUserLevel: 1,
    purchaseLimitPerUser: 1,
    baseSpeed: 74,
    defaultPersonality: 'friendly',
    personalityTraits: ['Gentle', 'Cozy', 'Affectionate'],
    specialEffects: ['Emerald Purr Sparkles'],
    specialAbility: 'Cozy Purr Aura (+5% Happiness boost)',
    abilities: makeFiveAbilities('cat_mochi', '🐱', {
      passive: ['Cozy Purr Aura', 'Passively boosts care happiness recovery when resting or hugging.', 'care_mood_boost', 5, 20],
      active: ['Sunbeam Stretch', 'Restores extra mood & energy immediately when activated.', 'care_mood_boost', 10, 25, 180],
      special: ['Whisker Rhythm', 'Increases Mini-Game XP rewards by up to 15%.', 'mini_game_bonus_pct', 6, 18, 600],
      exclusive: ['Silk Pounce Halo', 'Grants bonus Pet XP from chat & care actions.', 'pet_xp_bonus_pct', 8, 22, 900],
      evolution: ['Serene Feline Crown', 'Permanently amplifies all Pet XP gains while evolved.', 'pet_xp_bonus_pct', 10, 25],
    }),
    enabled: true,
    featured: true,
  },
  {
    id: 'puppy_buddy',
    name: 'Sunny Puppy',
    species: 'puppy',
    categoryGroup: 'Dogs',
    rarity: 'Common',
    description: 'Loyal golden pup always wagging its tail whenever your best friend texts.',
    emoji: '🐶',
    animationStyle: 'bouncy',
    priceCoins: 120,
    allowXpPurchase: true,
    priceXp: 150,
    collectionValue: 110,
    requiredUserLevel: 1,
    purchaseLimitPerUser: 1,
    baseSpeed: 82,
    defaultPersonality: 'playful',
    personalityTraits: ['Loyal', 'Bouncy', 'Cheerful'],
    specialEffects: ['Golden Tail Hearts'],
    specialAbility: 'Loyal Greeting (+2% Cheer bounce & race sprint)',
    abilities: makeFiveAbilities('puppy_buddy', '🐶', {
      passive: ['Loyal Tail Wag', 'Earn extra Friendship XP on friend interactions.', 'friendship_xp_bonus', 6, 20],
      active: ['Fetch Zoomies', 'Grants a brisk Pet Racing speed burst.', 'race_speed_boost', 8, 22, 240],
      special: ['Golden Bark Cheer', 'Boosts all Pet XP earned while active.', 'pet_xp_bonus_pct', 8, 20, 600],
      exclusive: ['Faithful Guardian Bond', 'Boosts Mini-Game bonus rewards for 20 minutes.', 'mini_game_bonus_pct', 10, 25, 900],
      evolution: ['Alpha Retriever Spirit', 'Master racing stride + extra Pet XP curve.', 'race_speed_boost', 12, 28],
    }),
    enabled: true,
  },
  {
    id: 'bunny_pebble',
    name: 'Pebble Rabbit',
    species: 'bunny',
    categoryGroup: 'Rabbits',
    rarity: 'Uncommon',
    description: 'Soft cotton-tail bunny that hops excitedly across quiet chat rooms.',
    emoji: '🐰',
    animationStyle: 'bouncy',
    priceCoins: 180,
    allowXpPurchase: true,
    priceXp: 240,
    collectionValue: 180,
    requiredUserLevel: 2,
    purchaseLimitPerUser: 1,
    baseSpeed: 86,
    defaultPersonality: 'shy',
    personalityTraits: ['Swift', 'Gentle', 'Bouncy'],
    specialEffects: ['Cotton Hop Dust'],
    specialAbility: 'Spring Leap (Higher mini-game jump cheer)',
    abilities: makeFiveAbilities('bunny_pebble', '🐰', {
      passive: ['Spring Paws', 'Boosts Pet Jump & Ball mini-game XP efficiency.', 'mini_game_bonus_pct', 6, 20],
      active: ['Clover Hop', 'Adds a clean speed burst during Pet Racing.', 'race_speed_boost', 9, 24, 240],
      special: ['Moonlight Ears', 'Improves Mystery Box rare reward luck.', 'mystery_luck_boost', 7, 20, 720],
      exclusive: ['Velvet Burrow Dash', 'Boosts Pet XP and mood recovery simultaneously.', 'care_mood_boost', 12, 28, 900],
      evolution: ['Star-Hop Sovereign', 'Permanent Mini-Game & Racing agility boost.', 'mini_game_bonus_pct', 12, 30],
    }),
    enabled: true,
  },
  {
    id: 'penguin_frost',
    name: 'Frost Penguin',
    species: 'penguin',
    categoryGroup: 'Penguins',
    rarity: 'Uncommon',
    description: 'Cool little glider in a sleek tuxedo suit keeping your chat vibe crisp.',
    emoji: '🐧',
    animationStyle: 'agile',
    priceCoins: 220,
    allowXpPurchase: true,
    priceXp: 280,
    collectionValue: 220,
    requiredUserLevel: 2,
    purchaseLimitPerUser: 1,
    baseSpeed: 80,
    defaultPersonality: 'funny',
    personalityTraits: ['Witty', 'Cool', 'Glider'],
    specialEffects: ['Frost Snowflake Mist'],
    specialAbility: 'Chill Waddle (Extra bubble wit)',
    abilities: makeFiveAbilities('penguin_frost', '🐧', {
      passive: ['Chill Belly Slide', 'Reduces energy loss & lifts care mood passively.', 'care_mood_boost', 6, 20],
      active: ['Ice Rink Glide', 'Triggers icy track acceleration in races.', 'race_speed_boost', 8, 22, 240],
      special: ['Tuxedo Comedy', 'Grants bonus Friendship XP when visiting friends.', 'friendship_xp_bonus', 10, 25, 600],
      exclusive: ['Glacier Focus', 'Adds crisp XP boost to Memory & Puzzle rounds.', 'mini_game_bonus_pct', 11, 26, 900],
      evolution: ['Emperor Polar Crest', 'Permanent passive Pet XP & chill aura amplification.', 'pet_xp_bonus_pct', 11, 26],
    }),
    enabled: true,
  },
  {
    id: 'bear_honey',
    name: 'Honey Bear',
    species: 'bear',
    categoryGroup: 'Bears',
    rarity: 'Uncommon',
    description: 'Warmhearted bear cub carrying forest honey and peaceful energy.',
    emoji: '🐻',
    animationStyle: 'cute',
    priceCoins: 260,
    allowXpPurchase: true,
    priceXp: 340,
    collectionValue: 260,
    requiredUserLevel: 3,
    purchaseLimitPerUser: 1,
    baseSpeed: 72,
    defaultPersonality: 'caring',
    personalityTraits: ['Warm', 'Protective', 'Calm'],
    specialEffects: ['Golden Honey Glow'],
    specialAbility: 'Warm Hug (Slower energy drain)',
    abilities: makeFiveAbilities('bear_honey', '🐻', {
      passive: ['Honey Jar Comfort', 'Boosts feeding & hug care gains.', 'care_mood_boost', 8, 24],
      active: ['Bear Embrace', 'Refreshes pet energy and radiates warm friendship XP.', 'friendship_xp_bonus', 9, 25, 240],
      special: ['Forest Hibernation', 'Generates steady Pet XP boost after naps.', 'pet_xp_bonus_pct', 8, 22, 720],
      exclusive: ['Amber Honeycomb', 'Improves rare find chance inside Mystery Boxes.', 'mystery_luck_boost', 10, 25, 900],
      evolution: ['Guardian Grizzly', 'Permanent maximum mood & care durability boost.', 'care_mood_boost', 14, 30],
    }),
    enabled: true,
  },
  {
    id: 'fox_ember',
    name: 'Ember Fox',
    species: 'fox',
    categoryGroup: 'Foxes',
    rarity: 'Rare',
    description: 'Clever sunset fox with fluffy tail tips and witty remarks.',
    emoji: '🦊',
    animationStyle: 'agile',
    priceCoins: 420,
    allowXpPurchase: true,
    priceXp: 550,
    collectionValue: 440,
    requiredUserLevel: 4,
    purchaseLimitPerUser: 1,
    baseSpeed: 94,
    defaultPersonality: 'smart',
    personalityTraits: ['Clever', 'Swift', 'Witty'],
    specialEffects: ['Amber Tail Embers'],
    specialAbility: 'Quick Mind (Hint glow in Memory & Puzzle games)',
    abilities: makeFiveAbilities('fox_ember', '🦊', {
      passive: ['Sharp Whiskers', 'Passively increases Mini-Game XP & score efficiency.', 'mini_game_bonus_pct', 8, 24],
      active: ['Sunset Dash', 'Ignites tail embers for a fast Pet Race boost.', 'race_speed_boost', 10, 26, 200],
      special: ['Tactical Spark', 'Raises chat & activity Pet XP rewards.', 'pet_xp_bonus_pct', 10, 24, 600],
      exclusive: ['Crimson Fortune', 'Increases Mystery Reward luck significantly.', 'mystery_luck_boost', 11, 28, 900],
      evolution: ['Nine-Spark Sage', 'Permanent wisdom multiplier for Pet XP & Puzzles.', 'mini_game_bonus_pct', 15, 32],
    }),
    enabled: true,
    featured: true,
  },
  {
    id: 'panda_bamboo',
    name: 'Bamboo Panda',
    species: 'panda',
    categoryGroup: 'Pandas',
    rarity: 'Rare',
    description: 'Zen roly-poly panda munching bamboo shoots between messages.',
    emoji: '🐼',
    animationStyle: 'cute',
    priceCoins: 460,
    allowXpPurchase: true,
    priceXp: 600,
    collectionValue: 480,
    requiredUserLevel: 4,
    purchaseLimitPerUser: 1,
    baseSpeed: 76,
    defaultPersonality: 'lazy',
    personalityTraits: ['Zen', 'Playful', 'Foodie'],
    specialEffects: ['Bamboo Leaf Breeze'],
    specialAbility: 'Zen Snack (Longer fullness after feeding)',
    abilities: makeFiveAbilities('panda_bamboo', '🐼', {
      passive: ['Zen Bamboo Chew', 'Adds sustained care fullness & calm happiness.', 'care_mood_boost', 9, 25],
      active: ['Roly-Poly Roll', 'Surprise burst of agility during races.', 'race_speed_boost', 9, 24, 240],
      special: ['Tranquil Lotus', 'Raises Mystery Box luck while peaceful.', 'mystery_luck_boost', 8, 24, 660],
      exclusive: ['Harmony Feast', 'Multiplies Feeding Challenge & care XP.', 'mini_game_bonus_pct', 11, 28, 900],
      evolution: ['Grand Jade Zen', 'Permanent dual boost to care mood & Pet XP.', 'pet_xp_bonus_pct', 13, 28],
    }),
    enabled: true,
  },
  {
    id: 'wolf_silver',
    name: 'Silver Wolf',
    species: 'wolf',
    categoryGroup: 'Wolves',
    rarity: 'Rare',
    description: 'Moonlit pack guardian loyal to close chat circles and race tracks.',
    emoji: '🐺',
    animationStyle: 'agile',
    priceCoins: 520,
    allowXpPurchase: true,
    priceXp: 680,
    collectionValue: 540,
    requiredUserLevel: 5,
    purchaseLimitPerUser: 1,
    baseSpeed: 98,
    defaultPersonality: 'adventurous',
    personalityTraits: ['Brave', 'Loyal', 'Swift'],
    specialEffects: ['Lunar Silver Mist'],
    specialAbility: 'Pack Spirit (Friend visit & race boost)',
    abilities: makeFiveAbilities('wolf_silver', '🐺', {
      passive: ['Pack Bond', 'Earn extra Friendship XP with every friend gift or visit.', 'friendship_xp_bonus', 10, 28],
      active: ['Moonlit Sprint', 'High-speed lunge across the Pet Racing track.', 'race_speed_boost', 12, 28, 180],
      special: ['Crescent Howl', 'Inspires bonus Pet XP across your activities.', 'pet_xp_bonus_pct', 10, 25, 600],
      exclusive: ['Silver Alpha Aura', 'Radiates a luminous aura boosting mini-games.', 'mini_game_bonus_pct', 12, 28, 900],
      evolution: ['Fenrir Mooncrest', 'Unlocks top-tier racing momentum permanently.', 'race_speed_boost', 16, 35],
    }),
    enabled: true,
  },
  {
    id: 'tiger_stripe',
    name: 'Blaze Tiger',
    species: 'tiger',
    categoryGroup: 'Tigers',
    rarity: 'Epic',
    description: 'Bold striped cub brimming with athletic energy and fearless leaps.',
    emoji: '🐯',
    animationStyle: 'majestic',
    priceCoins: 780,
    allowXpPurchase: true,
    priceXp: 980,
    collectionValue: 820,
    requiredUserLevel: 6,
    purchaseLimitPerUser: 1,
    baseSpeed: 104,
    defaultPersonality: 'energetic',
    personalityTraits: ['Fierce', 'Athletic', 'Bold'],
    specialEffects: ['Flame Stripe Trail'],
    specialAbility: 'Pounce Dash (Crisp sprint & jump burst)',
    abilities: makeFiveAbilities('tiger_stripe', '🐯', {
      passive: ['Fierce Stamina', 'Improves base racing speed & jump reflexes.', 'race_speed_boost', 8, 24],
      active: ['Blaze Pounce', 'Surges ahead in races & jump mini-games.', 'mini_game_bonus_pct', 12, 28, 220],
      special: ['Roar of Focus', 'Boosts Pet XP income across active sessions.', 'pet_xp_bonus_pct', 12, 28, 600],
      exclusive: ['Amber Fang Rush', 'Ignites competitive Aura Burst for races.', 'aura_burst', 14, 30, 900],
      evolution: ['Solar Sovereign Tiger', 'Permanent racing speed & XP mastery.', 'race_speed_boost', 18, 36],
    }),
    enabled: true,
  },
  {
    id: 'lion_royal',
    name: 'Royal Lion',
    species: 'lion',
    categoryGroup: 'Lions',
    rarity: 'Epic',
    description: 'Proud golden mane guardian respected across every Pet Fashion runway.',
    emoji: '🦁',
    animationStyle: 'royal',
    priceCoins: 850,
    allowXpPurchase: true,
    priceXp: 1120,
    collectionValue: 920,
    requiredUserLevel: 7,
    purchaseLimitPerUser: 1,
    baseSpeed: 96,
    defaultPersonality: 'caring',
    personalityTraits: ['Noble', 'Proud', 'Charismatic'],
    specialEffects: ['Sunlit Mane Sparkles'],
    specialAbility: 'Noble Mane (Runway pose glow & leadership)',
    abilities: makeFiveAbilities('lion_royal', '🦁', {
      passive: ['Royal Presence', 'Boosts Fashion & Friendship recognition XP.', 'friendship_xp_bonus', 11, 28],
      active: ['Golden Roar', 'Motivates your companion for extra Pet XP.', 'pet_xp_bonus_pct', 12, 28, 240],
      special: ['Sunlit Mane Halo', 'Creates a radiant aura burst during care & games.', 'aura_burst', 14, 30, 600],
      exclusive: ['Crown Vault Favor', 'Boosts Mystery Box rare loot luck.', 'mystery_luck_boost', 13, 30, 900],
      evolution: ['Emperor Golden Mane', 'Permanent prestige XP boost across features.', 'pet_xp_bonus_pct', 16, 35],
    }),
    enabled: true,
  },
  {
    id: 'dino_rex',
    name: 'Sprout Dinosaur',
    species: 'dinosaur',
    categoryGroup: 'Dinosaurs',
    rarity: 'Epic',
    description: 'Prehistoric cutie who loves snack time, playful stomps, and puzzles.',
    emoji: '🦕',
    animationStyle: 'bouncy',
    priceCoins: 920,
    allowXpPurchase: true,
    priceXp: 1240,
    collectionValue: 980,
    requiredUserLevel: 7,
    purchaseLimitPerUser: 1,
    baseSpeed: 88,
    defaultPersonality: 'naughty',
    personalityTraits: ['Playful', 'Mighty', 'Curious'],
    specialEffects: ['Emerald Footprint Ripples'],
    specialAbility: 'Playful Stomp (Extra sparkle & puzzle burst)',
    abilities: makeFiveAbilities('dino_rex', '🦕', {
      passive: ['Primeval Appetite', 'Care & Feeding games restore more mood & happiness.', 'care_mood_boost', 10, 26],
      active: ['Earthshaker Hop', 'Unleashes bouncy Mini-Game reward boost.', 'mini_game_bonus_pct', 13, 30, 240],
      special: ['Fossil Treasure Sense', 'Improves Mystery Box drop luck.', 'mystery_luck_boost', 11, 26, 660],
      exclusive: ['Rex Stomp Surge', 'Powers up Pet Racing & Aura Burst.', 'race_speed_boost', 14, 32, 900],
      evolution: ['Emerald Titan Rex', 'Permanent Pet XP & stomp aura amplification.', 'pet_xp_bonus_pct', 16, 35],
    }),
    enabled: true,
  },
  {
    id: 'dragon_jade',
    name: 'Jade Dragon',
    species: 'dragon',
    categoryGroup: 'Dragons',
    rarity: 'Legendary',
    description: 'Emerald sky-dragon soaring gracefully above active chat rooms.',
    emoji: '🐲',
    animationStyle: 'mythic',
    priceCoins: 1450,
    allowXpPurchase: true,
    priceXp: 2400,
    collectionValue: 1850,
    requiredUserLevel: 10,
    purchaseLimitPerUser: 1,
    baseSpeed: 112,
    defaultPersonality: 'adventurous',
    personalityTraits: ['Majestic', 'Fearless', 'Mystic'],
    specialEffects: ['Jade Wing Flame', 'Orbital Embers'],
    specialAbility: 'Emerald Wing Flame (Emerald dragon aura)',
    abilities: makeFiveAbilities('dragon_jade', '🐲', {
      passive: ['Dragon Scales', 'Protects mood & amplifies base Pet XP earning.', 'pet_xp_bonus_pct', 10, 28],
      active: ['Jade Skyflight', 'High-velocity aerial boost in Pet Racing.', 'race_speed_boost', 15, 34, 240],
      special: ['Emerald Breath', 'Unleashes massive Mini-Game bonus multiplier.', 'mini_game_bonus_pct', 15, 32, 600],
      exclusive: ['Dragon Hoard Eye', 'Substantially elevates Mystery Box luck.', 'mystery_luck_boost', 16, 35, 900],
      evolution: ['Celestial Wyrm Sovereign', 'Ultimate permanent dragon XP & Aura Burst mastery.', 'pet_xp_bonus_pct', 20, 40],
    }),
    enabled: true,
    featured: true,
  },
  {
    id: 'unicorn_prism',
    name: 'Prism Unicorn',
    species: 'unicorn',
    categoryGroup: 'Unicorns',
    rarity: 'Legendary',
    description: 'Shimmering horned companion scattering starlight dust while hopping.',
    emoji: '🦄',
    animationStyle: 'majestic',
    priceCoins: 1600,
    allowXpPurchase: true,
    priceXp: 2600,
    collectionValue: 2050,
    requiredUserLevel: 10,
    purchaseLimitPerUser: 1,
    baseSpeed: 108,
    defaultPersonality: 'friendly',
    personalityTraits: ['Radiant', 'Kind', 'Enchanting'],
    specialEffects: ['Rainbow Prism Dust'],
    specialAbility: 'Starlight Horn (Pastel shimmer aura)',
    abilities: makeFiveAbilities('unicorn_prism', '🦄', {
      passive: ['Prism Harmony', 'Boosts Friendship & Care mood healing together.', 'care_mood_boost', 12, 30],
      active: ['Rainbow Gallop', 'Dashing sparkle trail in Pet Racing.', 'race_speed_boost', 14, 32, 240],
      special: ['Starlight Blessing', 'Enhances chat & mini-game XP earnings.', 'pet_xp_bonus_pct', 14, 32, 600],
      exclusive: ['Mirage Wish', 'High luck boost inside Mystery Reward Boxes.', 'mystery_luck_boost', 16, 36, 900],
      evolution: ['Astral Alicorn Crown', 'Permanent radiant Aura Burst & XP blessing.', 'aura_burst', 20, 40],
    }),
    enabled: true,
  },
  {
    id: 'phoenix_solaris',
    name: 'Solaris Phoenix',
    species: 'phoenix',
    categoryGroup: 'Phoenixes',
    rarity: 'Mythical',
    description: 'Radiant firebird reborn from golden dawn embers.',
    emoji: '🔥',
    animationStyle: 'cosmic',
    priceCoins: 2400,
    allowXpPurchase: true,
    priceXp: 3400,
    collectionValue: 3400,
    requiredUserLevel: 12,
    purchaseLimitPerUser: 1,
    baseSpeed: 118,
    defaultPersonality: 'energetic',
    personalityTraits: ['Radiant', 'Immortal', 'Passionate'],
    specialEffects: ['Solar Flame Plumes'],
    specialAbility: 'Sunburst Plume (Warm flame halo)',
    abilities: makeFiveAbilities('phoenix_solaris', '🔥', {
      passive: ['Dawn Rebirth', 'Continuously revitalizes energy & Pet XP gains.', 'pet_xp_bonus_pct', 13, 32],
      active: ['Solar Flight', 'Explosive Phoenix sprint speed in Pet Racing.', 'race_speed_boost', 16, 36, 200],
      special: ['Sunburst Plume', 'Radiates golden flame burst boosting mini-games.', 'mini_game_bonus_pct', 16, 36, 600],
      exclusive: ['Ashen Miracle', 'Elite Mystery Box fortune & care surge.', 'mystery_luck_boost', 18, 38, 900],
      evolution: ['Eternal Sunbird', 'Permanent supreme XP & fiery Aura Burst.', 'aura_burst', 22, 42],
    }),
    enabled: true,
    featured: true,
  },
  {
    id: 'griffin_aether',
    name: 'Aether Griffin',
    species: 'griffin',
    categoryGroup: 'Fantasy',
    rarity: 'Mythical',
    description: 'Winged sky-guardian blending eagle grace with lion heart.',
    emoji: '🦅',
    animationStyle: 'mythic',
    priceCoins: 2650,
    allowXpPurchase: true,
    priceXp: 3650,
    collectionValue: 3650,
    requiredUserLevel: 14,
    purchaseLimitPerUser: 1,
    baseSpeed: 116,
    defaultPersonality: 'smart',
    personalityTraits: ['Vigilant', 'Regal', 'Soaring'],
    specialEffects: ['Aether Gale Feathers'],
    specialAbility: 'Skyglide Wings (Majestic wing flap)',
    abilities: makeFiveAbilities('griffin_aether', '🦅', {
      passive: ['Skyward Vigilance', 'Sharpens all mini-game XP rewards passively.', 'mini_game_bonus_pct', 12, 30],
      active: ['Gale Dive', 'Unrivaled aerodynamic boost in racing tracks.', 'race_speed_boost', 17, 36, 220],
      special: ['Aether Crest', 'Boosts Pet XP earned across chat & care.', 'pet_xp_bonus_pct', 15, 34, 600],
      exclusive: ['Cloud Citadel', 'Boosts friend gift & visit harmony.', 'friendship_xp_bonus', 18, 38, 900],
      evolution: ['Tempest Sovereign', 'Permanent sky mastery boosting Speed & Pet XP.', 'pet_xp_bonus_pct', 20, 42],
    }),
    enabled: true,
  },
  {
    id: 'celestial_astral',
    name: 'Astral Celestial',
    species: 'celestial',
    categoryGroup: 'Fantasy',
    rarity: 'Mythical',
    description: 'Cosmic spirit woven from constellations and midnight emerald nebulae.',
    emoji: '🐉',
    animationStyle: 'cosmic',
    priceCoins: 3200,
    allowXpPurchase: true,
    priceXp: 4200,
    unlockRequirement: 'Lv.15+ Collector or XP Pet Store',
    collectionValue: 4500,
    requiredUserLevel: 15,
    purchaseLimitPerUser: 1,
    baseSpeed: 120,
    defaultPersonality: 'smart',
    personalityTraits: ['Cosmic', 'Serene', 'Infinite'],
    specialEffects: ['Constellation Orbit', 'Emerald Nebula'],
    specialAbility: 'Constellation Halo (Orbital star aura)',
    abilities: makeFiveAbilities('celestial_astral', '🐉', {
      passive: ['Orbiting Starlight', 'Elevates Pet XP earned every session.', 'pet_xp_bonus_pct', 14, 34],
      active: ['Warp Comet', 'Cosmic warp acceleration in Pet Racing.', 'race_speed_boost', 18, 38, 200],
      special: ['Nebula Resonance', 'Boosts Mystery Box rare reward probability.', 'mystery_luck_boost', 17, 38, 600],
      exclusive: ['Astral Convergence', 'Amplifies Mini-Game & Chat XP.', 'mini_game_bonus_pct', 18, 40, 900],
      evolution: ['Galaxy Architect', 'Permanent cosmic aura & supreme XP harmony.', 'pet_xp_bonus_pct', 22, 45],
    }),
    enabled: true,
  },
  {
    id: 'secret_starlight',
    name: 'Starlight Kit',
    species: 'starlight_kit',
    categoryGroup: 'Secret Event',
    rarity: 'Secret',
    description: 'Ultra-rare Secret Event companion shimmering with aurora wishes.',
    emoji: '✨',
    animationStyle: 'cosmic',
    priceCoins: 4500,
    allowXpPurchase: true,
    priceXp: 4800,
    isLimitedEvent: true,
    isSecret: true,
    unlockRequirement: 'Secret Event Vault or Mystery Box Drop',
    collectionValue: 7500,
    requiredUserLevel: 12,
    purchaseLimitPerUser: 1,
    baseSpeed: 122,
    defaultPersonality: 'playful',
    personalityTraits: ['Secret', 'Luminous', 'Wishmaker'],
    specialEffects: ['Aurora Ribbon Trail', 'Diamond Starflakes'],
    specialAbility: 'Aurora Blessing (Multi-star aura trail)',
    abilities: makeFiveAbilities('secret_starlight', '✨', {
      passive: ['Wishmaker Glow', 'Boosts Pet XP & Mystery luck passively.', 'mystery_luck_boost', 15, 36],
      active: ['Shooting Starlight', 'Dazzling sprint speed in races.', 'race_speed_boost', 18, 40, 200],
      special: ['Aurora Cascade', 'Powerful temporary boost to all Pet XP.', 'pet_xp_bonus_pct', 16, 36, 600],
      exclusive: ['Secret Vault Echo', 'Massive mini-game multiplier when activated.', 'mini_game_bonus_pct', 18, 40, 900],
      evolution: ['Celestial Supernova', 'Permanent supreme Secret-tier aurora aura.', 'aura_burst', 25, 48],
    }),
    enabled: true,
  },
  // Exclusive Store Pets
  {
    id: 'unique_sakura_bunny',
    name: 'Sakura Moon Bunny',
    species: 'bunny',
    categoryGroup: 'Rabbits',
    rarity: 'Epic',
    description: 'Pearl-white lunar rabbit adorned with cherry-blossom petals and a crescent ribbon.',
    lore: 'Only adopts one guardian per account — brings serene spring warmth to every conversation.',
    emoji: '🌸',
    animationStyle: 'cute',
    priceCoins: 320,
    allowXpPurchase: true,
    priceXp: 1350,
    collectionValue: 1450,
    requiredUserLevel: 5,
    purchaseLimitPerUser: 1,
    baseSpeed: 92,
    defaultPersonality: 'caring',
    personalityTraits: ['Serene', 'Blossom', 'Caring'],
    specialEffects: ['Drifting Sakura Petals'],
    specialAbility: 'Petal Drift Aura (+12% Care Mood Recovery)',
    abilities: makeFiveAbilities('unique_sakura_bunny', '🌸', {
      passive: ['Petal Drift Aura', 'Gentle blossom breeze lifts care mood.', 'care_mood_boost', 12, 32],
      active: ['Spring Zephyr', 'Swift cherry-petal leap in Pet Racing.', 'race_speed_boost', 12, 30, 220],
      special: ['Crescent Bloom', 'Boosts Friendship XP on gifts & house visits.', 'friendship_xp_bonus', 14, 32, 600],
      exclusive: ['Hanami Blessing', 'Elevates Mystery Box fortune under sakura.', 'mystery_luck_boost', 15, 34, 900],
      evolution: ['Empress Moon Blossom', 'Permanent serene Pet XP & care mastery.', 'pet_xp_bonus_pct', 18, 38],
    }),
    isUniqueStore: true,
    editionLabel: 'Store Exclusive',
    featured: true,
    enabled: true,
  },
  {
    id: 'unique_obsidian_wyrm',
    name: 'Obsidian Emerald Wyrm',
    species: 'dragon',
    categoryGroup: 'Exclusive Legendary',
    rarity: 'Legendary',
    description: 'Volcanic obsidian dragonlet crowned with glowing emerald crystal spines and sleek wings.',
    lore: 'Forged inside deep jade caverns; prized centerpiece for serious Pet Store collectors.',
    emoji: '🐉',
    animationStyle: 'mythic',
    priceCoins: 650,
    allowXpPurchase: true,
    priceXp: 2850,
    collectionValue: 2650,
    requiredUserLevel: 10,
    purchaseLimitPerUser: 1,
    baseSpeed: 114,
    defaultPersonality: 'adventurous',
    personalityTraits: ['Volcanic', 'Armored', 'Exclusive'],
    specialEffects: ['Emerald Crystal Shards'],
    specialAbility: 'Crystal Crest Glow (Emerald Vault Shield)',
    abilities: makeFiveAbilities('unique_obsidian_wyrm', '🐉', {
      passive: ['Obsidian Scales', 'Enhances Pet XP resilience across activities.', 'pet_xp_bonus_pct', 12, 30],
      active: ['Magma Glide', 'Surges down Pet Racing tracks.', 'race_speed_boost', 15, 35, 220],
      special: ['Crystal Resonance', 'Amplifies Mini-Game XP & scores.', 'mini_game_bonus_pct', 15, 34, 600],
      exclusive: ['Vault Guardian', 'Boosts Mystery Box rare loot frequency.', 'mystery_luck_boost', 17, 36, 900],
      evolution: ['Abyssal Emerald Wyrm', 'Permanent legendary Vault aura mastery.', 'aura_burst', 20, 42],
    }),
    isUniqueStore: true,
    editionLabel: 'Limited Edition',
    featured: true,
    enabled: true,
  },
  {
    id: 'unique_astral_kitsune',
    name: 'Astral Kitsune',
    species: 'fox',
    categoryGroup: 'Exclusive Legendary',
    rarity: 'Mythical',
    description: 'Mystical nine-tailed cosmic fox with emerald-gold starlight tips shimmering in the night.',
    lore: 'Each tail carries a constellation memory; strictly one unique companion per owner.',
    emoji: '🦊',
    animationStyle: 'cosmic',
    priceCoins: 1150,
    allowXpPurchase: true,
    priceXp: 3600,
    collectionValue: 3800,
    requiredUserLevel: 12,
    purchaseLimitPerUser: 1,
    baseSpeed: 118,
    defaultPersonality: 'smart',
    personalityTraits: ['Nine-Tailed', 'Mystic', 'Cunning'],
    specialEffects: ['Nine-Tail Starlight'],
    specialAbility: 'Nine-Tail Starlight (Cosmic Hint Shimmer)',
    abilities: makeFiveAbilities('unique_astral_kitsune', '🦊', {
      passive: ['Foxfire Wisdom', 'Multiplies Puzzle & Memory mini-game XP.', 'mini_game_bonus_pct', 14, 34],
      active: ['Astral Blink', 'Ultra-fast teleport stride in Pet Racing.', 'race_speed_boost', 17, 38, 200],
      special: ['Constellation Tails', 'Boosts all Pet XP earned while shining.', 'pet_xp_bonus_pct', 15, 36, 600],
      exclusive: ['Star Shrine Miracle', 'Boosts Mystery Box rare reward weight.', 'mystery_luck_boost', 18, 38, 900],
      evolution: ['Celestial Nine-Tail', 'Permanent mythical Kitsune XP illumination.', 'pet_xp_bonus_pct', 22, 44],
    }),
    isUniqueStore: true,
    editionLabel: 'Collector Unique',
    featured: true,
    enabled: true,
  },
  {
    id: 'unique_nebula_lynx',
    name: 'Nebula Constellation Lynx',
    species: 'cat',
    categoryGroup: 'Exclusive Legendary',
    rarity: 'Mythical',
    description: 'Midnight celestial lynx whose tufted ears and dark coat trace living star maps.',
    lore: 'Watchful guardian of quiet late-night chats with luminous emerald sight.',
    emoji: '🌌',
    animationStyle: 'agile',
    priceCoins: 1350,
    allowXpPurchase: true,
    priceXp: 3900,
    collectionValue: 4100,
    requiredUserLevel: 14,
    purchaseLimitPerUser: 1,
    baseSpeed: 120,
    defaultPersonality: 'playful',
    personalityTraits: ['Star-Mapped', 'Graceful', 'Vigilant'],
    specialEffects: ['Star-Map Fur'],
    specialAbility: 'Stardust Pounce (Constellation Coat Glow)',
    abilities: makeFiveAbilities('unique_nebula_lynx', '🌌', {
      passive: ['Night-Vision Grace', 'Improves Mini-Game & Chat accuracy rewards.', 'mini_game_bonus_pct', 14, 34],
      active: ['Meteor Pounce', 'Rocket burst speed on any racing track.', 'race_speed_boost', 18, 38, 200],
      special: ['Star-Map Harmony', 'Boosts Friendship & Gift XP bonuses.', 'friendship_xp_bonus', 16, 36, 600],
      exclusive: ['Nebula Halo', 'Generates high Pet XP amplifier wave.', 'pet_xp_bonus_pct', 17, 38, 900],
      evolution: ['Void-Star Sovereign', 'Permanent cosmic Lynx aura & XP overdrive.', 'aura_burst', 22, 44],
    }),
    isUniqueStore: true,
    editionLabel: 'Collector Unique',
    featured: true,
    enabled: true,
  },
  {
    id: 'unique_crown_phoenix',
    name: 'Solaris Crowned Phoenix',
    species: 'phoenix',
    categoryGroup: 'Secret Event',
    rarity: 'Secret',
    description: 'Sovereign golden-crimson eclipse firebird trailing emerald tail plumes and sun crest.',
    lore: 'The rarest vault treasure in the NEXUS Pet Store — unmistakable radiant presence.',
    emoji: '👑',
    animationStyle: 'royal',
    priceCoins: 1850,
    allowXpPurchase: true,
    priceXp: 5200,
    collectionValue: 6200,
    requiredUserLevel: 15,
    purchaseLimitPerUser: 1,
    baseSpeed: 126,
    defaultPersonality: 'energetic',
    personalityTraits: ['Sovereign', 'Eclipse', 'Mythic'],
    specialEffects: ['Eclipse Solar Crown', 'Emerald Plume Trail'],
    specialAbility: 'Eclipse Rebirth Halo (Golden Tail Trail)',
    abilities: makeFiveAbilities('unique_crown_phoenix', '👑', {
      passive: ['Eclipse Radiance', 'Generates permanent sovereign Pet XP boost.', 'pet_xp_bonus_pct', 16, 38],
      active: ['Supernova Wing', 'Fastest racing velocity in Pet Universe.', 'race_speed_boost', 20, 42, 180],
      special: ['Vault Flame', 'Raises Mystery Box ultra-rare luck.', 'mystery_luck_boost', 18, 40, 600],
      exclusive: ['Solar Crown Pulse', 'Amplifies Mini-Game & Friendship XP simultaneously.', 'mini_game_bonus_pct', 20, 42, 900],
      evolution: ['Immortal Eclipse Monarch', 'Permanent supreme vault majesty across all stats.', 'pet_xp_bonus_pct', 25, 50],
    }),
    isUniqueStore: true,
    isLimitedEvent: true,
    isSecret: true,
    editionLabel: 'One-of-One Vault',
    featured: true,
    enabled: true,
  },
];

export const PET_UNIVERSE_CATALOG: PetCatalogItem[] = RAW_PET_CATALOG;

export const PET_UNIVERSE_ACCESSORIES: PetUniverseAccessoryItem[] = [
  { id: 'hat_beret', name: 'Cozy Beret', emoji: '🧢', category: 'hat', rarity: 'Common', priceCoins: 60, priceXp: 80, minLevel: 1, description: 'Casual street cap for daily chats.', enabled: true },
  { id: 'hat_wizard', name: 'Star Wizard Hat', emoji: '🧙', category: 'hat', rarity: 'Rare', priceCoins: 210, priceXp: 240, minLevel: 5, description: 'Mystic peaked hat with gold trim.', enabled: true },
  { id: 'hat_top', name: 'Gentleman Top Hat', emoji: '🎩', category: 'hat', rarity: 'Uncommon', priceCoins: 140, priceXp: 160, minLevel: 3, description: 'Dapper runway top hat.', enabled: true },
  { id: 'crown_leaf', name: 'Emerald Laurel', emoji: '🌿', category: 'crown', rarity: 'Uncommon', priceCoins: 160, priceXp: 180, minLevel: 4, description: 'Fresh forest crown.', enabled: true },
  { id: 'crown_royal', name: 'Golden Crown', emoji: '👑', category: 'crown', rarity: 'Legendary', priceCoins: 580, priceXp: 650, minLevel: 15, description: 'Regal crown for evolved champions.', isExclusive: true, enabled: true },
  { id: 'glasses_cool', name: 'Neon Shades', emoji: '🕶️', category: 'glasses', rarity: 'Uncommon', priceCoins: 110, priceXp: 130, minLevel: 2, description: 'Sleek dark sunglasses.', enabled: true },
  { id: 'glasses_nerd', name: 'Scholar Glasses', emoji: '🤓', category: 'glasses', rarity: 'Rare', priceCoins: 180, priceXp: 210, minLevel: 6, description: 'Smart round frames.', enabled: true },
  { id: 'clothes_scarf', name: 'Winter Scarf', emoji: '🧣', category: 'clothes', rarity: 'Common', priceCoins: 85, priceXp: 95, minLevel: 1, description: 'Warm knitted scarf.', enabled: true },
  { id: 'clothes_cape', name: 'Hero Cape', emoji: '🦸', category: 'clothes', rarity: 'Epic', priceCoins: 390, priceXp: 440, minLevel: 12, description: 'Flowing emerald-lined hero cape.', enabled: true },
  { id: 'wings_angel', name: 'Cloud Wings', emoji: '🪽', category: 'wings', rarity: 'Epic', priceCoins: 450, priceXp: 500, minLevel: 10, description: 'Soft feathered angel wings.', enabled: true },
  { id: 'wings_fairy', name: 'Prism Fairy Wings', emoji: '🦋', category: 'wings', rarity: 'Legendary', priceCoins: 690, priceXp: 780, minLevel: 20, description: 'Iridescent butterfly wings.', isExclusive: true, enabled: true },
  { id: 'shoes_sneakers', name: 'Sprint Sneakers', emoji: '👟', category: 'shoes', rarity: 'Common', priceCoins: 95, priceXp: 110, minLevel: 2, description: 'Comfy track shoes.', enabled: true },
  { id: 'shoes_boots', name: 'Star Boots', emoji: '🥾', category: 'shoes', rarity: 'Rare', priceCoins: 240, priceXp: 280, minLevel: 8, description: 'Adventure-ready boots.', enabled: true },
  { id: 'bg_meadow', name: 'Emerald Meadow', emoji: '🌾', category: 'background', rarity: 'Uncommon', priceCoins: 175, priceXp: 200, minLevel: 3, description: 'Breezy green backdrop.', enabled: true },
  { id: 'bg_cosmos', name: 'Nebula Backdrop', emoji: '🌌', category: 'background', rarity: 'Epic', priceCoins: 420, priceXp: 480, minLevel: 16, description: 'Deep starry night backdrop.', enabled: true },
  { id: 'aura_emerald', name: 'Nexus Pulse Aura', emoji: '💚', category: 'aura', rarity: 'Rare', priceCoins: 280, priceXp: 320, minLevel: 7, description: 'Signature dark-emerald glow ring.', tintColor: '#25D366', enabled: true },
  { id: 'aura_solar', name: 'Golden Halo Aura', emoji: '🌟', category: 'aura', rarity: 'Legendary', priceCoins: 640, priceXp: 720, minLevel: 26, description: 'Radiant golden elite ring.', tintColor: '#FBBF24', isExclusive: true, enabled: true },
  { id: 'fx_hearts', name: 'Floating Hearts FX', emoji: '💖', category: 'effect', rarity: 'Uncommon', priceCoins: 150, priceXp: 175, minLevel: 4, description: 'Gentle floating heart particles.', enabled: true },
  { id: 'fx_sakura', name: 'Blossom Petals FX', emoji: '🌸', category: 'effect', rarity: 'Epic', priceCoins: 360, priceXp: 410, minLevel: 14, description: 'Soft drifting cherry blossoms.', enabled: true },
];

export const PET_LEVEL_REWARDS: PetLevelRewardDefinition[] = [
  { level: 2, title: 'First Steps', badgeEmoji: '🐾', rewardCoins: 40, rewardXp: 25, description: 'Starter milestone celebration + Pet XP bonus.' },
  { level: 5, title: 'Friendly Bond', badgeEmoji: '🌱', rewardCoins: 75, rewardXp: 45, unlocksAccessoryId: 'hat_beret', description: 'Unlocks Cozy Beret + 45 Bonus XP.' },
  { level: 8, title: 'Playful Paws', badgeEmoji: '🎾', rewardCoins: 100, rewardXp: 65, unlocksAccessoryId: 'glasses_cool', description: '65 Bonus XP + Neon Shades.' },
  { level: 11, title: 'Advanced Evolution', badgeEmoji: '⚡', rewardCoins: 180, rewardXp: 110, unlocksEvolutionStage: 'advanced', description: 'Evolves Pet to Stage 2 (Advanced)!' },
  { level: 15, title: 'Horizon Explorer', badgeEmoji: '🧭', rewardCoins: 220, rewardXp: 150, unlocksAccessoryId: 'wings_angel', description: '150 Bonus XP + Cloud Wings unlock.' },
  { level: 20, title: 'Trusted Star', badgeEmoji: '💫', rewardCoins: 280, rewardXp: 200, unlocksAccessoryId: 'aura_emerald', description: '200 Bonus XP + Nexus Pulse Aura.' },
  { level: 26, title: 'Elite Evolution', badgeEmoji: '💎', rewardCoins: 400, rewardXp: 280, unlocksEvolutionStage: 'elite', description: 'Evolves Pet to Stage 3 (Elite)!' },
  { level: 32, title: 'Fashion Icon', badgeEmoji: '🎩', rewardCoins: 450, rewardXp: 320, unlocksAccessoryId: 'clothes_cape', description: '320 Bonus XP + Hero Cape.' },
  { level: 41, title: 'Legendary Awakening', badgeEmoji: '👑', rewardCoins: 750, rewardXp: 500, unlocksEvolutionStage: 'legendary', unlocksAccessoryId: 'crown_royal', description: 'Evolves Pet to Stage 4 (Legendary) + Crown!' },
  { level: 50, title: 'Pet Universe Master', badgeEmoji: '🏆', rewardCoins: 1200, rewardXp: 850, unlocksAccessoryId: 'aura_solar', description: 'Max Level 50 Grandmaster Prize!' },
];

export const PET_PERSONALITIES: Array<{
  id: PetPersonalityId;
  label: string;
  emoji: string;
  description: string;
  animationBias: 'idle' | 'happy' | 'excited' | 'sleeping' | 'playing';
  traits: string[];
}> = [
  { id: 'funny', label: 'Funny', emoji: '😜', description: 'Cracks lighthearted jokes & playful puns.', animationBias: 'happy', traits: ['Witty', 'Cheeky', 'Lively'] },
  { id: 'friendly', label: 'Friendly', emoji: '🤗', description: 'Warm, welcoming, always cheers friends on.', animationBias: 'happy', traits: ['Warm', 'Sociable', 'Kind'] },
  { id: 'smart', label: 'Smart', emoji: '🧠', description: 'Curious thinker offering clever little tips.', animationBias: 'idle', traits: ['Clever', 'Observant', 'Tactical'] },
  { id: 'lazy', label: 'Lazy', emoji: '😴', description: 'Loves naps, snacks, and slow cozy vibes.', animationBias: 'sleeping', traits: ['Cozy', 'Dreamy', 'Chill'] },
  { id: 'naughty', label: 'Naughty', emoji: '😈', description: 'Cheeky troublemaker with mischievous grins.', animationBias: 'playing', traits: ['Mischievous', 'Quick', 'Bold'] },
  { id: 'shy', label: 'Shy', emoji: '🥹', description: 'Sweet, gentle, blushes easily when praised.', animationBias: 'idle', traits: ['Gentle', 'Bashful', 'Sweet'] },
  { id: 'energetic', label: 'Energetic', emoji: '⚡', description: 'Non-stop bounce, zoomies, and hype!', animationBias: 'excited', traits: ['Hyper', 'Fast', 'Cheerful'] },
  { id: 'caring', label: 'Caring', emoji: '💚', description: 'Reminds you to drink water, rest & smile.', animationBias: 'happy', traits: ['Supportive', 'Loving', 'Calm'] },
  { id: 'adventurous', label: 'Adventurous', emoji: '🧭', description: 'Always ready to explore & race.', animationBias: 'excited', traits: ['Fearless', 'Explorer', 'Driven'] },
  { id: 'playful', label: 'Playful', emoji: '🎈', description: 'Loves mini-games, catching & ball games.', animationBias: 'playing', traits: ['Fun', 'Sprightly', 'Curious'] },
];

export const PET_MINI_GAME_META: Array<{
  id: PetMiniGameId;
  title: string;
  emoji: string;
  description: string;
  controlsHint: string;
  maxCoinsPerPlay: number;
}> = [
  { id: 'memory_match', title: 'Memory Match', emoji: '🃏', description: 'Flip & match Pet pairs in minimal moves.', controlsHint: 'Tap cards to flip & match', maxCoinsPerPlay: 35 },
  { id: 'pet_catch', title: 'Pet Catch', emoji: '🍎', description: 'Slide basket left/right to catch treats & dodge bombs.', controlsHint: 'Tap left/right or slide basket', maxCoinsPerPlay: 40 },
  { id: 'pet_puzzle', title: 'Pet Puzzle', emoji: '🧩', description: 'Arrange the 3x3 sliding tile grid in order.', controlsHint: 'Tap tiles next to the blank slot', maxCoinsPerPlay: 45 },
  { id: 'pet_jump', title: 'Pet Jump', emoji: '🦘', description: 'Time your jumps cleanly over oncoming obstacles.', controlsHint: 'Tap Jump button or track to leap', maxCoinsPerPlay: 40 },
  { id: 'pet_ball', title: 'Pet Ball Game', emoji: '⚽', description: 'Keep the bouncing ball in the air with your pet!', controlsHint: 'Tap the falling ball before it drops', maxCoinsPerPlay: 35 },
  { id: 'pet_feeding', title: 'Feeding Challenge', emoji: '🍓', description: 'Serve exact craved treats before the timer runs out.', controlsHint: 'Tap the treat matching the craving bubble', maxCoinsPerPlay: 40 },
];

export const DEFAULT_MINI_GAME_ADMIN_DEFS: PetMiniGameAdminDef[] = PET_MINI_GAME_META.map((m) => ({
  id: m.id,
  name: m.title,
  description: m.description,
  emoji: m.emoji,
  difficulty: m.id === 'pet_puzzle' || m.id === 'pet_jump' ? 'hard' : m.id === 'pet_catch' ? 'medium' : 'easy',
  baseXpReward: 12,
  bonusXpMax: m.maxCoinsPerPlay,
  dailyPlayLimit: 0,
  maxPlausibleScore: m.id === 'pet_puzzle' ? 1200 : 800,
  enabled: true,
}));

export const DEFAULT_RACE_ADMIN_CONFIG: PetRaceAdminConfig = {
  enabled: true,
  allowedFormats: ['solo_sprint', 'friend_duel', 'grand_prix'],
  entryMinLevel: 1,
  entryCostXp: 0,
  winXpReward: 45,
  runnerUpXpReward: 25,
  participationXpReward: 12,
  dailyRaceLimit: 12,
  speedAttrWeight: 1.0,
  minFinishSec: 3,
};

export const PET_HOUSE_ROOMS: Array<{
  id: PetHouseRoomCategory;
  label: string;
  emoji: string;
  defaultWallpaper: string;
  defaultFloor: string;
}> = [
  { id: 'living_room', label: 'Living Room', emoji: '🛋️', defaultWallpaper: '#132229', defaultFloor: '#1B2D35' },
  { id: 'bedroom', label: 'Bedroom', emoji: '🛏️', defaultWallpaper: '#151B2E', defaultFloor: '#1D253B' },
  { id: 'playground', label: 'Playground', emoji: '🛝', defaultWallpaper: '#10261F', defaultFloor: '#1A382B' },
  { id: 'garden', label: 'Garden', emoji: '🌿', defaultWallpaper: '#0E241C', defaultFloor: '#163B25' },
  { id: 'fantasy_room', label: 'Fantasy Room', emoji: '🪄', defaultWallpaper: '#1E1530', defaultFloor: '#271D40' },
  { id: 'seasonal_room', label: 'Seasonal Room', emoji: '❄️', defaultWallpaper: '#11212D', defaultFloor: '#193040' },
];

export const PET_HOUSE_CATALOG: PetHouseCatalogItem[] = [
  { id: 'furn_sofa', name: 'Emerald Sofa', emoji: '🛋️', type: 'furniture', roomCategory: 'living_room', rarity: 'Common', priceCoins: 90, priceXp: 90, widthPct: 18, heightPct: 16, enabled: true },
  { id: 'furn_table', name: 'Oak Tea Table', emoji: '🪵', type: 'furniture', roomCategory: 'any', rarity: 'Common', priceCoins: 65, priceXp: 65, widthPct: 14, heightPct: 12, enabled: true },
  { id: 'bed_cloud', name: 'Cozy Pet Bed', emoji: '🛏️', type: 'bed', roomCategory: 'bedroom', rarity: 'Uncommon', priceCoins: 110, priceXp: 110, widthPct: 16, heightPct: 15, enabled: true },
  { id: 'bed_hammock', name: 'Star Hammock', emoji: '🌙', type: 'bed', roomCategory: 'fantasy_room', rarity: 'Rare', priceCoins: 190, priceXp: 190, widthPct: 18, heightPct: 14, enabled: true },
  { id: 'toy_ball', name: 'Yarn & Ball', emoji: '🧶', type: 'toy', roomCategory: 'playground', rarity: 'Common', priceCoins: 50, priceXp: 50, widthPct: 10, heightPct: 10, enabled: true },
  { id: 'toy_tower', name: 'Climbing Tower', emoji: '🏰', type: 'toy', roomCategory: 'playground', rarity: 'Rare', priceCoins: 210, priceXp: 210, widthPct: 16, heightPct: 20, enabled: true },
  { id: 'plant_monstera', name: 'Emerald Fern', emoji: '🪴', type: 'plant', roomCategory: 'any', rarity: 'Common', priceCoins: 55, priceXp: 55, widthPct: 12, heightPct: 16, enabled: true },
  { id: 'plant_sakura', name: 'Bonsai Blossom', emoji: '🌸', type: 'plant', roomCategory: 'garden', rarity: 'Epic', priceCoins: 260, priceXp: 260, widthPct: 16, heightPct: 18, isExclusive: true, enabled: true },
  { id: 'lamp_glow', name: 'Warm Floor Lamp', emoji: '🪔', type: 'lamp', roomCategory: 'living_room', rarity: 'Uncommon', priceCoins: 85, priceXp: 85, widthPct: 10, heightPct: 16, enabled: true },
  { id: 'lamp_aurora', name: 'Aurora Crystal', emoji: '🔮', type: 'lamp', roomCategory: 'fantasy_room', rarity: 'Legendary', priceCoins: 340, priceXp: 340, widthPct: 12, heightPct: 16, isExclusive: true, enabled: true },
  { id: 'wall_star', name: 'Starlight Poster', emoji: '🖼️', type: 'wallpaper', roomCategory: 'bedroom', rarity: 'Uncommon', priceCoins: 75, priceXp: 75, widthPct: 14, heightPct: 14, enabled: true },
  { id: 'floor_rug', name: 'Velvet Heart Rug', emoji: '🟥', type: 'floor', roomCategory: 'any', rarity: 'Common', priceCoins: 70, priceXp: 70, widthPct: 22, heightPct: 12, enabled: true },
  { id: 'win_moon', name: 'Night Sky Window', emoji: '🪟', type: 'window', roomCategory: 'any', rarity: 'Rare', priceCoins: 145, priceXp: 145, widthPct: 16, heightPct: 16, enabled: true },
  { id: 'bg_garden_arch', name: 'Flower Arch', emoji: '🌺', type: 'background', roomCategory: 'garden', rarity: 'Rare', priceCoins: 180, priceXp: 180, widthPct: 20, heightPct: 18, enabled: true },
  { id: 'deco_trophy', name: 'Friend Trophy', emoji: '🏆', type: 'decoration', roomCategory: 'any', rarity: 'Epic', priceCoins: 240, priceXp: 240, widthPct: 12, heightPct: 14, enabled: true },
  { id: 'deco_snowman', name: 'Winter Plushie', emoji: '⛄', type: 'decoration', roomCategory: 'seasonal_room', rarity: 'Uncommon', priceCoins: 120, priceXp: 120, widthPct: 13, heightPct: 15, enabled: true },
];

export const DEFAULT_GIFT_CATALOG: PetGiftCatalogItem[] = [
  { id: 'gift_strawberry', name: 'Sweet Strawberry Basket', emoji: '🍓', category: 'food', priceXp: 20, friendshipXpBonus: 18, enabled: true },
  { id: 'gift_yarn', name: 'Emerald Yarn Ball', emoji: '🧶', category: 'toy', priceXp: 30, friendshipXpBonus: 24, enabled: true },
  { id: 'gift_ribbon', name: 'Starlight Silk Ribbon', emoji: '🎀', category: 'accessory', priceXp: 45, friendshipXpBonus: 32, enabled: true },
  { id: 'gift_lantern', name: 'Cozy Lantern Charm', emoji: '🏮', category: 'decor', priceXp: 60, friendshipXpBonus: 42, enabled: true },
  { id: 'gift_festival', name: 'Festival Fireworks Box', emoji: '🎆', category: 'event', priceXp: 85, friendshipXpBonus: 60, enabled: true },
];

export const DEFAULT_ADMIN_MISSIONS: PetAdminMissionDef[] = [
  { id: 'daily_care_3', title: 'Tender Pet Caregiver', description: 'Feed, play, hug, or rest your pet 3 times today.', emoji: '💚', frequency: 'daily', metric: 'care_any', target: 3, rewardXp: 25, difficulty: 'easy', enabled: true },
  { id: 'daily_game_2', title: 'Mini-Game Warmup', description: 'Complete 2 rounds inside the Pet Mini-Game Zone.', emoji: '🎮', frequency: 'daily', metric: 'minigame', target: 2, rewardXp: 35, difficulty: 'medium', enabled: true },
  { id: 'daily_ability_1', title: 'Ability Awakening', description: 'Trigger an Active, Special, or Exclusive Pet Ability.', emoji: '⚡', frequency: 'daily', metric: 'ability', target: 1, rewardXp: 30, difficulty: 'easy', enabled: true },
  { id: 'weekly_race_3', title: 'Arena Sprinter', description: 'Finish 3 Pet Races this week.', emoji: '🏁', frequency: 'weekly', metric: 'race', target: 3, rewardXp: 90, difficulty: 'hard', enabled: true },
  { id: 'weekly_gift_2', title: 'Generous Companion', description: 'Send 2 friend gifts this week.', emoji: '🎁', frequency: 'weekly', metric: 'gift', target: 2, rewardXp: 70, difficulty: 'medium', enabled: true },
];

export const DEFAULT_MYSTERY_BOXES: PetMysteryBoxDef[] = [
  { id: 'box_emerald', name: 'Emerald Mystery Box', emoji: '🎁', rarity: 'Rare', costXp: 0, description: 'Daily free gameplay box with transparent drop odds.', enabled: true },
  { id: 'box_starlight', name: 'Starlight Collector Vault', emoji: '✨', rarity: 'Legendary', costXp: 120, description: 'XP-unlocked collector box with boosted Epic & Secret odds.', enabled: true },
];

export const PET_MYSTERY_DEFAULT_TIERS: PetMysteryRewardTier[] = [
  { id: 'tier_coins_small', label: 'Starter XP & Coin Pouch', emoji: '⚡', rarity: 'Common', weightPct: 45, coinsMin: 30, coinsMax: 65, xpBonus: 18, enabled: true },
  { id: 'tier_coins_med', label: 'Lucky XP Stash', emoji: '🌟', rarity: 'Uncommon', weightPct: 30, coinsMin: 75, coinsMax: 130, xpBonus: 35, enabled: true },
  { id: 'tier_acc_rare', label: 'Mystery Fashion Gear', emoji: '🕶️', rarity: 'Rare', weightPct: 15, coinsMin: 90, coinsMax: 150, xpBonus: 50, unlocksAccessoryId: 'glasses_nerd', enabled: true },
  { id: 'tier_epic_stash', label: 'Emerald Hero Vault', emoji: '💎', rarity: 'Epic', weightPct: 7, coinsMin: 180, coinsMax: 280, xpBonus: 80, unlocksAccessoryId: 'clothes_cape', enabled: true },
  { id: 'tier_secret_kit', label: 'Secret Starlight Drop', emoji: '✨', rarity: 'Secret', weightPct: 3, coinsMin: 300, coinsMax: 500, xpBonus: 150, unlocksPetId: 'secret_starlight', enabled: true },
];

export const PET_SPEECH_PRESET_LINES: PetSpeechBubbleEntry[] = [
  { id: 'bn_1', language: 'bn', mood: 'happy', personality: 'friendly', text: 'তুমি ফিরে আসায় আমার খুব ভালো লাগছে! 💚', enabled: true },
  { id: 'bn_2', language: 'bn', mood: 'hungry', personality: 'any', text: 'একটু খাবার দিলে আমি খুশি হতাম! 🍓', enabled: true },
  { id: 'bn_3', language: 'bn', mood: 'sleepy', personality: 'lazy', text: 'একটু ঘুম পেলে বেশ হতো… 😴', enabled: true },
  { id: 'bn_4', language: 'bn', mood: 'any', personality: 'caring', text: 'পানি খেয়েছ তো? একটু বিশ্রাম নাও! ✨', enabled: true },
  { id: 'bn_5', language: 'bn', mood: 'excited', personality: 'energetic', text: 'চলো মিনি গেম খেলি অথবা দৌড় দেই! ⚡', enabled: true },
  { id: 'bl_1', language: 'banglish', mood: 'happy', personality: 'funny', text: 'Ajke chat vibe ta darun lagche! 😎', enabled: true },
  { id: 'bl_2', language: 'banglish', mood: 'any', personality: 'playful', text: 'Ektu tap korle ami jump dibo! 🎾', enabled: true },
  { id: 'bl_3', language: 'banglish', mood: 'hungry', personality: 'any', text: 'Pet khali khali lagche, snack dao na! 🍎', enabled: true },
  { id: 'bl_4', language: 'banglish', mood: 'any', personality: 'naughty', text: 'Ami kintu shob message chup kore dekhchi 👀✨', enabled: true },
  { id: 'bl_5', language: 'banglish', mood: 'any', personality: 'caring', text: 'Beshi rat hoile ghumiye poro kintu! 🌙', enabled: true },
  { id: 'en_1', language: 'en', mood: 'happy', personality: 'friendly', text: 'Always happier hanging out with you! 💚', enabled: true },
  { id: 'en_2', language: 'en', mood: 'hungry', personality: 'any', text: 'Snack time? My tummy just rumbled! 🍪', enabled: true },
  { id: 'en_3', language: 'en', mood: 'sleepy', personality: 'lazy', text: 'Five more minutes of cozy cloud nap... 💤', enabled: true },
  { id: 'en_4', language: 'en', mood: 'any', personality: 'smart', text: 'Fun fact: Kind replies earn bonus Pet XP! 🧠', enabled: true },
  { id: 'en_5', language: 'en', mood: 'excited', personality: 'adventurous', text: 'Ready for a friendly race or mini-game! 🏁', enabled: true },
  { id: 'en_6', language: 'en', mood: 'any', personality: 'shy', text: 'H-hi... thanks for visiting me today 🥹', enabled: true },
  { id: 'en_7', language: 'en', mood: 'sad', personality: 'any', text: 'A quick hug would brighten my mood! 🫂', enabled: true },
];

export const DEFAULT_PET_UNIVERSE_CONFIG: PetUniverseConfig = {
  petCollectionEnabled: true,
  petShopEnabled: true,
  petProfileEnabled: true,
  liveAnimationStudioEnabled: true,
  petEvolutionEnabled: true,
  allowXpPetPurchase: true,
  storePurchasesPaused: false,
  allowMultiplePetOwnership: false,
  maxOwnedPetsPerUser: 24,
  globalMaintenanceMode: false,
  maintenanceMessage: 'Pet Universe is undergoing scheduled maintenance. Please check back shortly.',
  emergencyFreeze: false,
  announcementBanner: '',
  coinRewardsEnabled: true,
  starterPetCoins: 200,
  speechBubblesEnabled: true,
  speechDefaultLanguage: 'mixed',
  speechFrequencySec: 18,
  speechBubbleDurationSec: 5,
  cameraZoomEnabled: true,
  minZoom: 0.65,
  maxZoom: 2.0,
  defaultZoom: 1,
  defaultSizePx: 68,
  pinchZoomEnabled: true,
  doubleTapZoomEnabled: true,
  dragSensitivity: 1,
  fullscreenAllowed: true,
  careSystemEnabled: true,
  careCooldownSec: 6,
  offlinePunishmentDisabled: true,
  accessoriesShopEnabled: true,
  miniGamesEnabled: true,
  dailyMiniGameCap: 25,
  miniGameCoinRewardCap: 45,
  miniGameCooldownSec: 5,
  petRacingEnabled: true,
  maxRaceParticipants: 6,
  raceConfig: DEFAULT_RACE_ADMIN_CONFIG,
  petFriendshipEnabled: true,
  maxFriendsPerPet: 50,
  friendshipInteractionCooldownSec: 15,
  friendshipXpPerInteraction: 12,
  petVisitAndGiftEnabled: true,
  dailyGiftLimit: 10,
  missionsEnabled: true,
  leaderboardEnabled: true,
  mysteryBoxEnabled: true,
  dailyMysteryBoxLimit: 3,
  fashionShowEnabled: true,
  fashionWeeklyTheme: 'Emerald Starlight Gala',
  petHouseEnabled: true,
  aiPersonalityEnabled: true,
  aiGeminiDialogueEnabled: true,
  aiDailyLimitPerUser: 25,
  aiFallbackDialogue: 'Always cheering for you in every chat! 💚',
  abilitiesSystemEnabled: true,
  maxGlobalAbilityBonusPct: 45,
  reducedMotionDefault: false,
  lowRamOptimization: false,
  moderationReportsEnabled: true,
  specialEventActive: false,
  specialEventBanner: 'Starlight Harvest Festival — Double Mini-Game Cheers!',
  seasonalThemeName: 'Emerald Classic',
  customCatalogPets: [],
  storeCatalogOverrides: {},
  deletedCatalogPetIds: [],
  customAbilities: [],
  abilityOverrides: {},
  deletedAbilityIds: [],
  miniGameDefs: DEFAULT_MINI_GAME_ADMIN_DEFS,
  customMissions: DEFAULT_ADMIN_MISSIONS,
  giftCatalog: DEFAULT_GIFT_CATALOG,
  customAccessories: [],
  accessoryOverrides: {},
  deletedAccessoryIds: [],
  customHouseItems: [],
  houseItemOverrides: {},
  deletedHouseItemIds: [],
  mysteryBoxes: DEFAULT_MYSTERY_BOXES,
  customPersonalities: [],
  customSpeechLines: [],
  mysteryRewardTable: PET_MYSTERY_DEFAULT_TIERS,
};

export function getMergedPetCatalog(
  universeCfg?: Partial<PetUniverseConfig> | null,
  includeDisabled = false
): PetCatalogItem[] {
  const deleted = new Set(Array.isArray(universeCfg?.deletedCatalogPetIds) ? universeCfg!.deletedCatalogPetIds : []);
  const overrides = universeCfg?.storeCatalogOverrides || {};
  const custom = Array.isArray(universeCfg?.customCatalogPets) ? universeCfg!.customCatalogPets : [];
  const byId = new Map<string, PetCatalogItem>();
  for (const item of PET_UNIVERSE_CATALOG) {
    if (deleted.has(item.id)) continue;
    const ov = overrides[item.id];
    const merged: PetCatalogItem = ov ? { ...item, ...ov, id: item.id } : item;
    if (!Array.isArray(merged.abilities) || merged.abilities.length === 0) {
      merged.abilities = item.abilities;
    }
    byId.set(item.id, merged);
  }
  for (const item of custom) {
    if (!item?.id || deleted.has(item.id)) continue;
    const ov = overrides[item.id];
    const baseAbilities =
      Array.isArray(item.abilities) && item.abilities.length > 0
        ? item.abilities
        : makeFiveAbilities(item.id, item.emoji || '🐾', {
            passive: [item.specialAbility || 'Companion Harmony', 'Passively strengthens pet mood and XP focus.', 'pet_xp_bonus_pct', 6, 20],
            active: ['Spark Burst', 'Temporary energetic boost during care & chats.', 'care_mood_boost', 10, 25, 240],
            special: ['Agile Trail', 'Boosts speed inside Pet Racing events.', 'race_speed_boost', 10, 25, 600],
            exclusive: ['Collector Fortune', 'Improves Mystery Box luck and Mini-Game XP.', 'mini_game_bonus_pct', 12, 28, 900],
            evolution: ['Evolved Crest', 'Permanent evolution mastery across Universe modes.', 'pet_xp_bonus_pct', 15, 35],
          });
    byId.set(item.id, ov ? { ...item, abilities: baseAbilities, ...ov, id: item.id } : { ...item, abilities: baseAbilities });
  }
  const list = Array.from(byId.values());
  return includeDisabled ? list : list.filter((p) => p.enabled !== false);
}

export function getResolvedAbilitiesForPet(
  petCatalogId: string,
  universeCfg?: Partial<PetUniverseConfig> | null,
  includeDisabled = false
): PetAbilityDefinition[] {
  const deleted = new Set(Array.isArray(universeCfg?.deletedAbilityIds) ? universeCfg!.deletedAbilityIds : []);
  const overrides = universeCfg?.abilityOverrides || {};
  const catalog = getMergedPetCatalog(universeCfg, true);
  const pet = catalog.find((p) => p.id === petCatalogId) || catalog[0];
  const baseAbilities = Array.isArray(pet?.abilities) ? pet.abilities : [];
  const custom = (Array.isArray(universeCfg?.customAbilities) ? universeCfg!.customAbilities : []).filter(
    (a) => a && a.id && (!a.petCatalogId || a.petCatalogId === 'global' || a.petCatalogId === petCatalogId)
  );
  const byId = new Map<string, PetAbilityDefinition>();
  for (const ab of [...baseAbilities, ...custom]) {
    if (!ab?.id || deleted.has(ab.id)) continue;
    const ov = overrides[ab.id];
    byId.set(ab.id, ov ? { ...ab, ...ov, id: ab.id } : ab);
  }
  const tierOrder: Record<string, number> = { passive: 1, active: 2, special: 3, exclusive: 4, evolution: 5 };
  const merged = Array.from(byId.values()).sort(
    (a, b) => (tierOrder[a.abilityType] || 9) - (tierOrder[b.abilityType] || 9) || a.unlockLevel - b.unlockLevel
  );
  return includeDisabled ? merged : merged.filter((a) => a.enabled !== false);
}

export function computeAbilityEffectValue(
  ability: PetAbilityDefinition,
  upgradeLevel = 1,
  maxGlobalPct = 45
): number {
  const lv = Math.max(1, Math.min(ability.maxUpgradeLevel || 5, Math.floor(upgradeLevel)));
  const raw = (ability.effectConfig?.baseValue || 0) + (lv - 1) * (ability.effectConfig?.perUpgradeValue || 0);
  const capped = Math.min(raw, ability.maxEffectLimit || 100, maxGlobalPct || 100);
  return Math.max(0, Math.round(capped * 10) / 10);
}

export function getMergedAccessoriesCatalog(
  universeCfg?: Partial<PetUniverseConfig> | null,
  includeDisabled = false
): PetUniverseAccessoryItem[] {
  const deleted = new Set(Array.isArray(universeCfg?.deletedAccessoryIds) ? universeCfg!.deletedAccessoryIds : []);
  const overrides = universeCfg?.accessoryOverrides || {};
  const custom = Array.isArray(universeCfg?.customAccessories) ? universeCfg!.customAccessories : [];
  const byId = new Map<string, PetUniverseAccessoryItem>();
  for (const item of [...PET_UNIVERSE_ACCESSORIES, ...custom]) {
    if (!item?.id || deleted.has(item.id)) continue;
    const merged = overrides[item.id] ? { ...item, ...overrides[item.id], id: item.id } : item;
    byId.set(item.id, { ...merged, priceXp: merged.priceXp ?? merged.priceCoins });
  }
  const list = Array.from(byId.values());
  return includeDisabled ? list : list.filter((i) => i.enabled !== false);
}

export function getMergedHouseCatalog(
  universeCfg?: Partial<PetUniverseConfig> | null,
  includeDisabled = false
): PetHouseCatalogItem[] {
  const deleted = new Set(Array.isArray(universeCfg?.deletedHouseItemIds) ? universeCfg!.deletedHouseItemIds : []);
  const overrides = universeCfg?.houseItemOverrides || {};
  const custom = Array.isArray(universeCfg?.customHouseItems) ? universeCfg!.customHouseItems : [];
  const byId = new Map<string, PetHouseCatalogItem>();
  for (const item of [...PET_HOUSE_CATALOG, ...custom]) {
    if (!item?.id || deleted.has(item.id)) continue;
    const merged = overrides[item.id] ? { ...item, ...overrides[item.id], id: item.id } : item;
    byId.set(item.id, { ...merged, priceXp: merged.priceXp ?? merged.priceCoins });
  }
  const list = Array.from(byId.values());
  return includeDisabled ? list : list.filter((i) => i.enabled !== false);
}

export function getMergedGiftCatalog(
  universeCfg?: Partial<PetUniverseConfig> | null,
  includeDisabled = false
): PetGiftCatalogItem[] {
  const list =
    Array.isArray(universeCfg?.giftCatalog) && universeCfg!.giftCatalog!.length > 0
      ? universeCfg!.giftCatalog!
      : DEFAULT_GIFT_CATALOG;
  return includeDisabled ? list : list.filter((g) => g.enabled !== false);
}

export function getMergedMissionsCatalog(
  universeCfg?: Partial<PetUniverseConfig> | null,
  includeDisabled = false
): PetAdminMissionDef[] {
  const list =
    Array.isArray(universeCfg?.customMissions) && universeCfg!.customMissions!.length > 0
      ? universeCfg!.customMissions!
      : DEFAULT_ADMIN_MISSIONS;
  return includeDisabled ? list : list.filter((m) => m.enabled !== false);
}

export function getMergedMysteryBoxes(
  universeCfg?: Partial<PetUniverseConfig> | null,
  includeDisabled = false
): PetMysteryBoxDef[] {
  const list =
    Array.isArray(universeCfg?.mysteryBoxes) && universeCfg!.mysteryBoxes!.length > 0
      ? universeCfg!.mysteryBoxes!
      : DEFAULT_MYSTERY_BOXES;
  return includeDisabled ? list : list.filter((b) => b.enabled !== false);
}

export function getMergedMysteryTiers(
  universeCfg?: Partial<PetUniverseConfig> | null,
  includeDisabled = false
): PetMysteryRewardTier[] {
  const list =
    Array.isArray(universeCfg?.mysteryRewardTable) && universeCfg!.mysteryRewardTable!.length > 0
      ? universeCfg!.mysteryRewardTable!
      : PET_MYSTERY_DEFAULT_TIERS;
  return includeDisabled ? list : list.filter((t) => t.enabled !== false);
}

export function getMergedMiniGameDefs(
  universeCfg?: Partial<PetUniverseConfig> | null
): PetMiniGameAdminDef[] {
  const custom = Array.isArray(universeCfg?.miniGameDefs) ? universeCfg!.miniGameDefs! : [];
  const byId = new Map<string, PetMiniGameAdminDef>();
  for (const d of DEFAULT_MINI_GAME_ADMIN_DEFS) byId.set(d.id, d);
  for (const d of custom) {
    if (d?.id) byId.set(d.id, d);
  }
  return Array.from(byId.values());
}

export function getMergedPersonalities(
  universeCfg?: Partial<PetUniverseConfig> | null,
  includeDisabled = false
): PetPersonalityDef[] {
  const builtins: PetPersonalityDef[] = PET_PERSONALITIES.map((p) => ({
    id: p.id,
    label: p.label,
    emoji: p.emoji,
    description: p.description,
    traits: p.traits,
    dialogues: {
      happy: [`Feeling super ${p.label.toLowerCase()} with you! ${p.emoji}`],
      hungry: [`A quick snack would keep my ${p.label.toLowerCase()} energy going! 🍓`],
      sleepy: [`Curled up and feeling cozy… 💤`],
      excited: [`Let's play mini-games or race together! ⚡`],
      interaction: [`Thanks for caring for me! 💚`],
      special: [`Special bond moment unlocked! ✨`],
    },
    enabled: true,
  }));
  const custom = Array.isArray(universeCfg?.customPersonalities) ? universeCfg!.customPersonalities : [];
  const byId = new Map<string, PetPersonalityDef>();
  for (const p of builtins) byId.set(String(p.id), p);
  for (const p of custom) {
    if (p?.id) byId.set(String(p.id), p);
  }
  const all = Array.from(byId.values());
  return includeDisabled ? all : all.filter((p) => p.enabled !== false);
}

export function pickDeterministicSpeechLine(params: {
  language: PetSpeechLanguage;
  personality: PetPersonalityId;
  mood?: 'happy' | 'hungry' | 'sleepy' | 'excited' | 'sad' | 'any';
  customLines?: PetSpeechBubbleEntry[];
}): string {
  const pool = [
    ...(Array.isArray(params.customLines) ? params.customLines.filter((l) => l.enabled !== false) : []),
    ...PET_SPEECH_PRESET_LINES,
  ];
  const langFiltered =
    params.language === 'mixed' ? pool : pool.filter((l) => l.language === params.language);
  const byPersonality = langFiltered.filter(
    (l) => l.personality === params.personality || l.personality === 'any'
  );
  const byMood = byPersonality.filter((l) => !params.mood || l.mood === params.mood || l.mood === 'any');
  const finalPool = byMood.length > 0 ? byMood : byPersonality.length > 0 ? byPersonality : pool;
  const pick = finalPool[Math.floor(Math.random() * finalPool.length)];
  return pick?.text || 'Happy to chat with you! 💚';
}
