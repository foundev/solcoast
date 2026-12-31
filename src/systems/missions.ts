import * as THREE from 'three';
import { distXZ } from '../core/math';
import type { Uniform as NpcUniformKind } from '../art/people';
import { getGroundHeight } from '../world/cityData';
import { FLOOR_STRIDE_Y, INTERIORS, INTERIOR_ORIGIN_Y, interiorLocalToWorld, type InteriorId } from '../world/interiors';
import { EXTRA_MISSIONS } from './missionsExtra';
import { EXPANSION_MISSIONS } from './missionsExpansion';

export type MissionCategory =
  | 'RACE'
  | 'COURIER'
  | 'EXPLORE'
  | 'VALET'
  | 'HEIST'
  | 'CONTRACT'
  | 'PURSUIT'
  | 'SMUGGLER';

export interface MissionGiverDef {
  /** Unique NPC identifier; for indoor givers, matches the InteriorNpcDef.id inside that venue. */
  npcId: string;
  name: string;
  role: string;
  locationLabel: string;
  /** Portrait accent color hex string (e.g. '#ffcf5c') for the RPG dialogue modal & nameplate. */
  accentColor: string;
  avatarIndex: number;
  uniform?: NpcUniformKind;
  /** If set, this contact lives inside an enterable venue instead of standing outdoors on the street. */
  indoorVenueId?: InteriorId;
  /** Facing yaw in radians for outdoor sidewalk/plaza Mission Givers. */
  facingYaw: number;
  /** Opening spoken greeting when the player initiates conversation. */
  greeting: string;
  /** Full RPG mission pitch / briefing paragraph shown in the Quest Offer card. */
  briefing: string;
  /** Optional follow-up dialogue question button label. */
  intelPrompt: string;
  /** Answer spoken when the player asks for local intel / tips. */
  intelResponse: string;
  /** Spoken line upon clicking Accept Mission. */
  acceptLine: string;
  /** Spoken line if talked to while this mission is already active. */
  inProgressLine: string;
  /** Spoken line when talked to after completing the mission (offering replay). */
  replayGreeting: string;
}

export interface MissionStep {
  label: string;
  /** World-space outdoor waypoint (for interior steps, this is the venue's sidewalk entrance). */
  x: number;
  z: number;
  radius: number;
  requireOnFoot?: boolean;
  requireInCar?: boolean;
  requireVehicleId?: string;
  /** If set, player must be inside this enterable venue at local (interiorX, interiorZ). */
  requireInteriorId?: InteriorId;
  interiorX?: number;
  interiorZ?: number;
  interiorRadius?: number;
  /** Storey of the venue, where several lie above one another. */
  interiorFloor?: number;
  /** Least height for an outdoor step, such as the roof of a car park. */
  minY?: number;
  /** Optional NPC ID for indoor/outdoor turn-in marker (?) matching. */
  targetNpcId?: string;
  /** If true, player must press [E] within radius instead of auto-triggering on proximity. */
  requireInteract?: boolean;
  interactPrompt?: string;
  /** Minimum speed in MPH required when passing this waypoint. */
  minSpeedMph?: number;
  /** Raises or clears Sol Coast Police Wanted Stars (0–5) when this step completes. */
  triggerHeatLevel?: 0 | 1 | 2 | 3 | 4 | 5;
  /** If true, player must have zero City Heat (evade pursuit or hit a Respray Bay) to complete this step. */
  requireZeroHeat?: boolean;
  /** Story/radio dialogue toast shown when this step is completed. */
  dialogue?: string;
}

export interface MissionUpdateContext {
  activeInteriorId?: InteriorId | null;
  interactPressed?: boolean;
  speedMph?: number;
  heatLevel?: number;
  /** Height of the player outdoors, and their storey indoors. */
  playerY?: number;
  floor?: number;
}

export interface MissionDef {
  id: string;
  title: string;
  district: string;
  category: MissionCategory;
  difficulty: 1 | 2 | 3;
  description: string;
  /** Sidewalk / plaza / venue-entrance coordinate (NEVER in the middle of a driving lane!). */
  startX: number;
  startZ: number;
  startRadius: number;
  timeLimitSec: number; // 0 = untimed
  rewardCash: number;
  giver: MissionGiverDef;
  steps: MissionStep[];
}

const CORE_MISSIONS: MissionDef[] = [
  {
    id: 'ocean-drive-sprint',
    title: 'Ocean Drive Sprint',
    district: 'Ocean Drive',
    category: 'RACE',
    difficulty: 1,
    description: 'Tear north up Ocean Drive, cross the Causeway to Key Sol, and race back.',
    startX: 154.5,
    startZ: 10,
    startRadius: 5.0,
    timeLimitSec: 110,
    rewardCash: 2500,
    giver: {
      npcId: 'giver-marco',
      name: 'Marco "Apex" Reyes',
      role: 'Street Race Promoter',
      locationLabel: 'Ocean Drive Boardwalk Promenade',
      accentColor: '#ff5e8e',
      avatarIndex: 0,
      facingYaw: -Math.PI * 0.5,
      greeting: 'You brought clean tires to Ocean Drive? Good. The coastal grid opens in thirty seconds.',
      briefing:
        'We run a classic open-circuit sprint straight up Ocean Drive, across Key Sol Causeway, around the island villa loop, and back down the strip. Beat 110 seconds and the $2,500 purse is yours.',
      intelPrompt: 'Any tips for the Key Sol loop?',
      intelResponse:
        'Feather the handbrake [Space] into the North Point hairpin — the palms hide the apex, and oncoming traffic loves the inner lane.',
      acceptLine: 'Clock starts the second you roll out. Burn up Ocean Drive!',
      inProgressLine: 'Clock is ticking, driver! Get back in your ride and hit the coastal checkpoints!',
      replayGreeting: 'Back to beat your Ocean Drive record? The stopwatch is warm whenever you are.',
    },
    steps: [
      { label: 'Blast North up Ocean Drive', x: 140, z: -110, radius: 13, requireInCar: true },
      { label: 'Hit the Key Sol Causeway entrance', x: 140, z: -200, radius: 13, requireInCar: true },
      { label: 'Cross the Causeway arch onto Key Sol', x: 262, z: -200, radius: 13, requireInCar: true },
      { label: 'Sweep around Key Sol North Point', x: 338, z: -255, radius: 14, requireInCar: true },
      { label: 'Drift the South Villa bend', x: 338, z: -145, radius: 14, requireInCar: true },
      { label: 'Sprint back to the Ocean Drive finish', x: 140, z: 70, radius: 15, requireInCar: true },
    ],
  },
  {
    id: 'south-pier-drop',
    title: 'South Pier Drop',
    district: 'South Pier',
    category: 'COURIER',
    difficulty: 1,
    description: 'Park at South Pier, run out on foot to the lighthouse, and deliver the case Downtown.',
    startX: 154.5,
    startZ: 132,
    startRadius: 5.0,
    timeLimitSec: 120,
    rewardCash: 3200,
    giver: {
      npcId: 'giver-talia',
      name: 'Talia Cruz',
      role: 'Harbor Courier Dispatcher',
      locationLabel: 'South Pier Boardwalk Entrance',
      accentColor: '#2cf3ff',
      avatarIndex: 2,
      facingYaw: -Math.PI * 0.5,
      greeting: 'Hey — I need reliable legs and a fast car before the ferry customs shift changes.',
      briefing:
        'A waterproof lockbox was left out at the South Pier Lighthouse Pavilion. Cars cannot clear the timber bollards, so park at the pier gate, sprint down the planks on foot, then run the case straight to Downtown Biscayne.',
      intelPrompt: 'Why can’t we drive onto the pier?',
      intelResponse:
        'Timber deck is foot-only — hold [Shift] to sprint past the surf walkers and grab the box before the timer bleeds out.',
      acceptLine: 'Perfect. Park by the pier gate, sprint to the lighthouse, and get that case Downtown!',
      inProgressLine: 'Still waiting on that Biscayne drop — hurry before the harbor window closes!',
      replayGreeting: 'Another offshore courier drop just hit the lighthouse if you want another $3,200.',
    },
    steps: [
      { label: 'Drive to the South Pier entrance', x: 154, z: 160, radius: 12, requireInCar: true },
      { label: 'Exit car [E] and run on foot to the Lighthouse Pavilion', x: 268, z: 160, radius: 10, requireOnFoot: true },
      { label: 'Hop back in a car and deliver the case to Downtown Biscayne', x: -200, z: -110, radius: 15, requireInCar: true },
    ],
  },
  {
    id: 'neon-midnight-run',
    title: 'Neon Strip Run',
    district: 'Neon Strip',
    category: 'COURIER',
    difficulty: 1,
    description: 'Hit four electric Midtown club drops before the clock runs dry.',
    startX: -9.5,
    startZ: -34,
    startRadius: 5.0,
    timeLimitSec: 90,
    rewardCash: 3000,
    giver: {
      npcId: 'giver-vex',
      name: 'DJ Vex',
      role: 'Nightlife Promoter',
      locationLabel: 'Neon Blvd East Sidewalk',
      accentColor: '#d874ff',
      avatarIndex: 4,
      facingYaw: -Math.PI * 0.5,
      greeting: 'Yo! Half the Midtown promoters are still waiting on tonight’s VIP wristband crates.',
      briefing:
        'Hit four Midtown club drops in 90 seconds flat: Club Solaris up north, Brickell Velvet west, Midtown Arcade south, and finish at Collins Terrace. Fast corners, zero excuses.',
      intelPrompt: 'Which route is quickest?',
      intelResponse:
        'Go clockwise — North Neon Ave first, cut diagonal through 5th Street, then full throttle east to Collins.',
      acceptLine: 'Crates are loaded! Light up Neon Strip before the doors open!',
      inProgressLine: 'Doors open any minute — hit all four Midtown club drops!',
      replayGreeting: 'Midtown crowd is packed again — want another high-speed promoter run?',
    },
    steps: [
      { label: 'Drop at Club Solaris (North Neon Ave)', x: -20, z: -110, radius: 13, requireInCar: true },
      { label: 'Swing west to Brickell Velvet Lounge', x: -110, z: -20, radius: 13, requireInCar: true },
      { label: 'Cut south to Midtown Arcade', x: -20, z: 70, radius: 13, requireInCar: true },
      { label: 'Finish at Collins Terrace', x: 70, z: -20, radius: 14, requireInCar: true },
    ],
  },
  {
    id: 'boardwalk-stroll',
    title: 'Boardwalk Scoop',
    district: 'Palm Plaza',
    category: 'EXPLORE',
    difficulty: 1,
    description: 'Explore Sol Coast on foot from Palm Plaza down to the golden beach lifeguard towers.',
    startX: 34,
    startZ: 24,
    startRadius: 5.0,
    timeLimitSec: 0,
    rewardCash: 1800,
    giver: {
      npcId: 'giver-sunny',
      name: 'Sunny Morales',
      role: 'Coastal Lifestyle Photographer',
      locationLabel: 'Palm Plaza Fountain Park',
      accentColor: '#ffcf5c',
      avatarIndex: 1,
      facingYaw: Math.PI * 0.5,
      greeting: 'Hey traveler! Looking to stretch your legs and earn some easy boardwalk cash?',
      briefing:
        'I’m scouting golden-hour angles from Palm Plaza down to the Sol Beach lifeguard towers. Walk east onto the boardwalk, check both lifeguard stations on the sand, and loop back up the boardwalk steps. Untimed and relaxed.',
      intelPrompt: 'What else is around Palm Plaza?',
      intelResponse:
        'There’s a street espresso stand on the boardwalk, Hotel Solaire right up Ocean Drive, and hidden cash briefcases tucked near the piers.',
      acceptLine: 'Awesome — enjoy the ocean breeze and check in at each beach point on foot!',
      inProgressLine: 'Take your time — check both lifeguard towers on the golden sand and head back up the boardwalk.',
      replayGreeting: 'The ocean light is gorgeous today — care for another coastal boardwalk scout?',
    },
    steps: [
      { label: 'Walk east to the Boardwalk Promenade', x: 159, z: 10, radius: 9, requireOnFoot: true },
      { label: 'Check the Central Lifeguard Tower on the sand', x: 190, z: 10, radius: 9, requireOnFoot: true },
      { label: 'Stroll south along the surf to the South Lifeguard Tower', x: 190, z: 105, radius: 9, requireOnFoot: true },
      { label: 'Return up the boardwalk steps', x: 159, z: 70, radius: 10, requireOnFoot: true },
    ],
  },
  {
    id: 'marina-valet-express',
    title: 'Marina Valet Express',
    district: 'Marina Cove',
    category: 'VALET',
    difficulty: 1,
    description: 'Take the parked Key Sol Spyder from Marina Cove and deliver it to Collins Hotel Row.',
    startX: 10,
    startZ: 175,
    startRadius: 5.0,
    timeLimitSec: 95,
    rewardCash: 3500,
    giver: {
      npcId: 'giver-devon',
      name: 'Devon Brooks',
      role: 'Marina Valet Captain',
      locationLabel: 'Marina Cove Waterfront Promenade',
      accentColor: '#46f7b4',
      avatarIndex: 3,
      uniform: 'bellhop',
      facingYaw: 0,
      greeting: 'Thank goodness — my lead valet just bailed and a VIP yacht owner needs his white Spyder upstairs on Collins.',
      briefing:
        'Hop into the white Key Sol Spyder parked right behind me at Marina Cove, cruise west along Marina Boulevard to clear dock security, and deliver it spotless to Collins Hotel Row within 95 seconds.',
      intelPrompt: 'Has to be the white Spyder?',
      intelResponse:
        'Strictly the Key Sol Spyder — look for the white open-top convertible parked right along Marina Cove.',
      acceptLine: 'Keys are in the ignition! Take the Key Sol Spyder up to Collins Hotel Row!',
      inProgressLine: 'Remember — only the white Key Sol Spyder counts for the VIP handoff!',
      replayGreeting: 'Another yacht charter wants the Spyder shuttled to Collins — interested?',
    },
    steps: [
      {
        label: 'Enter the white Key Sol Spyder parked at Marina Cove',
        x: 18,
        z: 164,
        radius: 14,
        requireVehicleId: 'keysol-spyder',
      },
      {
        label: 'Cruise west along the Marina Boulevard',
        x: -110,
        z: 160,
        radius: 15,
        requireVehicleId: 'keysol-spyder',
      },
      {
        label: 'Deliver the Key Sol Spyder to Collins Hotel Row',
        x: 70,
        z: -110,
        radius: 15,
        requireVehicleId: 'keysol-spyder',
      },
    ],
  },
  {
    id: 'sol-coast-grand-tour',
    title: 'Sol Coast Grand Tour',
    district: 'Downtown Biscayne',
    category: 'RACE',
    difficulty: 2,
    description: 'A full-city coastal circuit linking Downtown, Marina Cove, Ocean Drive, and Key Sol.',
    startX: -98.5,
    startZ: -98.5,
    startRadius: 5.0,
    timeLimitSec: 150,
    rewardCash: 4500,
    giver: {
      npcId: 'giver-julian',
      name: 'Julian Vance',
      role: 'Coastal Circuit Marshal',
      locationLabel: 'Downtown Biscayne Plaza Sidewalk',
      accentColor: '#ffcf5c',
      avatarIndex: 5,
      uniform: 'concierge',
      facingYaw: Math.PI * 0.75,
      greeting: 'Every serious driver in Sol Coast earns their stripes on the Grand Tour.',
      briefing:
        'Five brutal checkpoints linking Downtown Biscayne, the Harbor Corner, South Pier waterfront, Ocean Drive straightaway, Key Sol East Overlook, and back to Palm Plaza North. You have 150 seconds.',
      intelPrompt: 'What car handles the Tour best?',
      intelResponse:
        'Anything with long gears — the Solstice GT or Ferrari shines on the Ocean Drive straight and Key Sol Causeway.',
      acceptLine: 'Green flag! Drop south through Biscayne and don’t lift on the waterfront!',
      inProgressLine: 'Stay on the gas — five checkpoints from Harbor Corner to Palm Plaza!',
      replayGreeting: 'Ready to shave a few seconds off your Grand Tour benchmark?',
    },
    steps: [
      { label: 'Head south through Biscayne to the Harbor Corner', x: -200, z: 160, radius: 15, requireInCar: true },
      { label: 'Race east along the Marina waterfront to South Pier', x: 140, z: 160, radius: 15, requireInCar: true },
      { label: 'Full throttle north up Ocean Drive to the Causeway', x: 140, z: -200, radius: 15, requireInCar: true },
      { label: 'Loop out to Key Sol East Overlook', x: 338, z: -200, radius: 16, requireInCar: true },
      { label: 'Return across the bridge to Palm Plaza North', x: 25, z: -20, radius: 16, requireInCar: true },
    ],
  },
  {
    id: 'wynwood-mural-dash',
    title: 'Wynwood Mural Dash',
    district: 'Wynwood Arts',
    category: 'COURIER',
    difficulty: 1,
    description: 'Weave through the Wynwood gallery blocks and deliver fresh prints to Sol Coast Arena.',
    startX: -122.0,
    startZ: -276,
    startRadius: 5.0,
    timeLimitSec: 105,
    rewardCash: 3400,
    giver: {
      npcId: 'giver-kira',
      name: 'Kira Solis',
      role: 'Street Art Printmaker',
      locationLabel: 'Wynwood Arts District Sidewalk',
      accentColor: '#ff7c8a',
      avatarIndex: 2,
      facingYaw: Math.PI * 0.5,
      greeting: 'Fresh limited-edition mural prints just came off the press — and the Arena exhibition opens in two minutes!',
      briefing:
        'Swing past Wynwood Central Gallery to grab the tube, thread north through the mural alleys, and run the prints up the expressway side of town to Sol Coast Arena Plaza before 105 seconds run out.',
      intelPrompt: 'Any shortcut to the Arena?',
      intelResponse:
        'Wynwood blocks are super square — stay in the wide center lanes, then take Coral Way straight north. It runs right to the Arena doors.',
      acceptLine: 'Tubes are sealed — fly through Wynwood and drop them at the Arena!',
      inProgressLine: 'The Arena crowd is waiting on those prints — keep moving!',
      replayGreeting: 'Second print run is dry if you want another $3,400 Wynwood dash.',
    },
    steps: [
      { label: 'Pick up prints at Wynwood Central Gallery', x: -200, z: -290, radius: 14, requireInCar: true },
      { label: 'Cut north past the mural alleys', x: -290, z: -380, radius: 14, requireInCar: true },
      { label: 'Deliver to Sol Coast Arena Plaza', x: -380, z: -838, radius: 16, requireInCar: true },
    ],
  },
  {
    id: 'coral-heights-cruise',
    title: 'Coral Heights Tour',
    district: 'Coral Heights',
    category: 'EXPLORE',
    difficulty: 1,
    description: 'Cruise the Mediterranean boulevards of Coral Heights and shoot hoops at Coral Park.',
    startX: -314,
    startZ: 46,
    startRadius: 5.0,
    timeLimitSec: 0,
    rewardCash: 2200,
    giver: {
      npcId: 'giver-mateo',
      name: 'Mateo Delgado',
      role: 'Coral Park Local Coach',
      locationLabel: 'Coral Park Courtside Walk',
      accentColor: '#ffb347',
      avatarIndex: 3,
      facingYaw: Math.PI,
      greeting: 'Welcome to Coral Heights! Best terracotta rooftops and pickup basketball in the whole city.',
      briefing:
        'Take a laid-back neighborhood circuit: cruise west down Coral Boulevard, step out on foot at the Coral Park Courts, and finish down at the West Marina Overlook. No timer — just enjoy the drive and pocket $2,200.',
      intelPrompt: 'Can I actually shoot hoops here?',
      intelResponse:
        'You bet — walk right up to the Coral Park hoop on foot and press [E] to drain a jumper for bonus cash!',
      acceptLine: 'Enjoy the Mediterranean breeze — cruise Coral Blvd and check out the courts!',
      inProgressLine: 'Take it easy out there — cruise Coral Blvd, step onto the court, and finish at West Marina.',
      replayGreeting: 'Always good to see a familiar face in Coral Heights. Want another tour?',
    },
    steps: [
      { label: 'Drive west down Coral Boulevard', x: -380, z: 70, radius: 14, requireInCar: true },
      { label: 'Pull up to Coral Park Courts and step out [E]', x: -335, z: 25, radius: 12, requireOnFoot: true },
      { label: 'Head south to the West Marina Overlook', x: -380, z: 160, radius: 15, requireInCar: true },
    ],
  },
  {
    id: 'north-beach-grand-prix',
    title: 'North Bay Grand Prix',
    district: 'North Beach',
    category: 'RACE',
    difficulty: 2,
    description: 'Flat-out resort boulevard sprint across North Beach, Wynwood, and back down Ocean Drive.',
    startX: 82.0,
    startZ: -278,
    startRadius: 5.0,
    timeLimitSec: 125,
    rewardCash: 4200,
    giver: {
      npcId: 'giver-sienna',
      name: 'Sienna Brooks',
      role: 'Resort Racing Steward',
      locationLabel: 'North Beach Collins Sidewalk',
      accentColor: '#2cf3ff',
      avatarIndex: 1,
      facingYaw: -Math.PI * 0.5,
      greeting: 'North Beach’s resort strip is wide open — ready to run the North Bay Grand Prix?',
      briefing:
        'Launch north to the North Bay Overlook, sweep west along North Boulevard past Wynwood, dive through Midtown, and sprint back up to the North Beach Resort Strip inside 125 seconds.',
      intelPrompt: 'Watch out for anything on North Boulevard?',
      intelResponse:
        'There’s a live speed trap along the northern straight — hit it fast and you’ll pocket a bonus payout on top of the race purse!',
      acceptLine: 'Timers live! Blast north to the Bay Overlook!',
      inProgressLine: 'Keep your speed up through Midtown and finish on the North Beach strip!',
      replayGreeting: 'Want another crack at the North Bay Grand Prix leaderboard?',
    },
    steps: [
      { label: 'Fly north to North Bay Overlook', x: 140, z: -380, radius: 15, requireInCar: true },
      { label: 'Sweep west across North Boulevard', x: -110, z: -380, radius: 15, requireInCar: true },
      { label: 'Dive south through Midtown', x: -20, z: -200, radius: 15, requireInCar: true },
      { label: 'Finish at the North Beach Resort Strip', x: 140, z: -290, radius: 15, requireInCar: true },
    ],
  },
  {
    id: 'vault-job-biscayne',
    title: 'The Biscayne Vault Job',
    district: 'Bayview Heights',
    category: 'HEIST',
    difficulty: 3,
    description: 'Meet Valeria at Bayview Sky Lounge, grab thermal gear at Port Sol, crack Biscayne Reserve Vault, shake Heat, and stash the score on Key Sol.',
    startX: -35.5,
    startZ: -605.0,
    startRadius: 5.0,
    timeLimitSec: 0,
    rewardCash: 12000,
    giver: {
      npcId: 'bayview-valeria',
      name: 'Valeria',
      role: 'Syndicate Heist Architect',
      locationLabel: 'Inside Bayview Sky Lounge (VIP Backroom)',
      accentColor: '#ff5e8e',
      avatarIndex: 1,
      indoorVenueId: 'bayview-penthouse',
      facingYaw: 0,
      greeting: 'I heard you were the sharpest wheel in Sol Coast. Sit down — I have a $12,000 vault job with your name on it.',
      briefing:
        'Biscayne Reserve Bank holds unregistered bearer bonds in its rear steel vault. Collect the thermal kit at Port Sol Cargo Yard, crack the vault inside Biscayne Reserve, shake Heat Level 3 at Sol Coast Customs Bay, and stash the haul inside Key Sol Villa Safehouse.',
      intelPrompt: 'How do I survive Heat Level 3?',
      intelResponse:
        'The second the vault opens, six metro interceptors scramble. Drive straight into Rico’s orange Respray Bay outside Sol Coast Customs for an instant clean plate and zero Heat.',
      acceptLine: 'Override codes are live. Grab the thermal kit down at Port Sol Cargo Yard next.',
      inProgressLine: 'Keep moving — Port Sol thermal kit, Biscayne Vault, Respray Bay, then Key Sol Safehouse.',
      replayGreeting: 'Biscayne Reserve just restocked their vault. Ready to run the score back?',
    },
    steps: [
      {
        label: 'Enter Bayview Sky Lounge & meet Valeria in the VIP Backroom [E]',
        x: -35.5,
        z: -605.0,
        radius: 6,
        requireInteriorId: 'bayview-penthouse',
        interiorX: -14.0,
        interiorZ: -4.2,
        interiorRadius: 4.5,
        targetNpcId: 'bayview-valeria',
        requireInteract: true,
        interactPrompt: 'Talk to Valeria — Collect Vault Override Codes',
        dialogue: 'Valeria: "Override codes are live. Grab the thermal kit down at Port Sol Cargo Yard next."',
      },
      {
        label: 'Drive to Port Sol Cargo Yard & grab the thermal vault kit [E]',
        x: -470,
        z: 244,
        radius: 12,
        requireInteract: true,
        interactPrompt: 'Secure Vault Thermal Kit',
        dialogue: 'Valeria (Radio): "Kit secured. Head straight to Biscayne Reserve Bank in Downtown."',
      },
      {
        label: 'Enter Biscayne Reserve Bank & crack the Steel Vault in the back [E]',
        x: -125.5,
        z: -65.0,
        radius: 6,
        requireInteriorId: 'biscayne-vault',
        interiorX: 0,
        interiorZ: -14.5,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Crack Biscayne Reserve Steel Vault',
        triggerHeatLevel: 3,
        dialogue: 'ALARM TRIPPED! Vault cleared — get outside, hit Sol Coast Customs Bay to clear Heat Level 3!',
      },
      {
        label: 'Escape patrol & respray at Sol Coast Customs Bay (Zero Heat required)',
        x: -560,
        z: -155,
        radius: 14,
        requireInCar: true,
        requireZeroHeat: true,
        dialogue: 'Rico (Radio): "Fresh coat, clean plates! Take the bonds across the Causeway to Key Sol Villa."',
      },
      {
        label: 'Enter Key Sol Villa Safehouse & stash the score on the Ops Table [E]',
        x: 273.5,
        z: -222.0,
        radius: 6,
        requireInteriorId: 'keysol-safehouse',
        interiorX: 0,
        interiorZ: -5.5,
        interiorRadius: 4.8,
        targetNpcId: 'safehouse-mina',
        requireInteract: true,
        interactPrompt: 'Stash Biscayne Vault Score on Ops Table',
        triggerHeatLevel: 0,
        dialogue: 'Valeria (Radio): "Flawless score. Your $12,000 cut is wired — Sol Coast is yours."',
      },
    ],
  },
  {
    id: 'midnight-boost',
    title: 'Midnight Syndicate Boost',
    district: 'Everglade Edge',
    category: 'CONTRACT',
    difficulty: 2,
    description: 'Take Rico’s tuning contract inside Sol Coast Customs, trip the Ocean Drive radar at 105+ MPH, and deliver clean to Starlight Key.',
    startX: -575.5,
    startZ: -155.0,
    startRadius: 5.0,
    timeLimitSec: 210,
    rewardCash: 6500,
    giver: {
      npcId: 'customs-rico',
      name: 'Rico',
      role: 'Chief Customs Tuner',
      locationLabel: 'Inside Sol Coast Customs Garage',
      accentColor: '#ff8a3d',
      avatarIndex: 0,
      indoorVenueId: 'sol-customs',
      facingYaw: 0,
      greeting: 'Hey! A high-roller buyer on Starlight Key wants certified telemetry proof before he wires $6,500.',
      briefing:
        'Take your fastest coupe east, trip the Ocean Drive speed radar at 105+ MPH, run north across North Bay Causeway while shaking Heat Level 2, and deliver clean to Starlight Key East Overlook.',
      intelPrompt: 'Can you clear my Heat if patrol locks on?',
      intelResponse:
        'Any orange Respray Garage across the city wipes Heat instantly for $100 — there’s one right outside my shop and another over by North Beach!',
      acceptLine: 'Buyer wants proof of speed. Hit 105+ MPH past Ocean Drive radar and watch out for patrol!',
      inProgressLine: 'Hit 105+ MPH past Ocean Drive radar, shake the heat, and deliver to Starlight Key!',
      replayGreeting: 'Another Starlight buyer wants a speed-certified delivery — up for another $6,500 run?',
    },
    steps: [
      {
        label: 'Step inside Sol Coast Customs & talk to Rico in the garage bay [E]',
        x: -575.5,
        z: -155.0,
        radius: 6,
        requireInteriorId: 'sol-customs',
        interiorX: -1.8,
        interiorZ: -5.2,
        interiorRadius: 4.8,
        targetNpcId: 'customs-rico',
        requireInteract: true,
        interactPrompt: 'Accept Boost Contract from Rico',
        dialogue: 'Rico: "Buyer on Starlight Key wants proof of speed. Hit 105+ MPH past Ocean Drive radar!"',
      },
      {
        label: 'Blast past the Ocean Drive Radar at 105+ MPH',
        x: 140,
        z: -60,
        radius: 16,
        requireInCar: true,
        minSpeedMph: 105,
        triggerHeatLevel: 2,
        dialogue: 'RADAR FLASH! Patrol alerted (Heat 2) — floor it north to North Bay Causeway!',
      },
      {
        label: 'Tear east across the North Bay Causeway onto Starlight Key',
        x: 200,
        z: -380,
        radius: 16,
        requireInCar: true,
        dialogue: 'Rico (Radio): "Lose the patrol or hit a Respray Bay, then drop the car on Starlight East Loop!"',
      },
      {
        label: 'Deliver clean (Zero Heat) to Starlight Key East Overlook',
        x: 390,
        z: -384,
        radius: 15,
        requireInCar: true,
        requireZeroHeat: true,
      },
    ],
  },
  {
    id: 'harbor-run',
    title: 'Port Sol Manifest',
    district: 'Marina Cove',
    category: 'SMUGGLER',
    difficulty: 2,
    description: 'Meet Captain Vega inside Marina Cove Yacht Club, grab the cargo manifest at Port Sol, and deliver it to Café Habana.',
    startX: -35.5,
    startZ: 115.0,
    startRadius: 5.0,
    timeLimitSec: 200,
    rewardCash: 5800,
    giver: {
      npcId: 'marina-vega',
      name: 'Captain Vega',
      role: 'Yacht Charter Skipper',
      locationLabel: 'Inside Marina Cove Yacht Club',
      accentColor: '#2cf3ff',
      avatarIndex: 4,
      indoorVenueId: 'marina-charter',
      facingYaw: 0,
      greeting: 'Ahoy — my container ship just cleared Port Sol’s west quay, and I need the manifest moved discreetly.',
      briefing:
        'Drive to Port Sol West Quay to snag the sealed shipping manifest, cut north along Everglade Way if harbor patrol gets curious, and hand the folder personally to Sofia inside Café Habana.',
      intelPrompt: 'Is Port Sol guarded?',
      intelResponse:
        'Harbor security usually pings Heat Level 1 when you lift the case — swing north up Everglade Way to lose them fast.',
      acceptLine: 'Container manifest is waiting on the west quay at Port Sol. Move quick!',
      inProgressLine: 'Grab the manifest at Port Sol West Quay and get it straight to Sofia inside Café Habana.',
      replayGreeting: 'Another freighter docked at Port Sol — want to run another manifest for $5,800?',
    },
    steps: [
      {
        label: 'Enter Marina Cove Yacht Club & meet Captain Vega [E]',
        x: -35.5,
        z: 115.0,
        radius: 6,
        requireInteriorId: 'marina-charter',
        interiorX: -5.2,
        interiorZ: 1.8,
        interiorRadius: 4.8,
        targetNpcId: 'marina-vega',
        requireInteract: true,
        interactPrompt: 'Get Port Sol Manifest Orders from Captain Vega',
        dialogue: 'Captain Vega: "Container manifest is waiting on the west quay at Port Sol. Move quick!"',
      },
      {
        label: 'Drive to Port Sol West Quay & pick up the manifest case [E]',
        x: -574,
        z: 258,
        radius: 13,
        requireInteract: true,
        interactPrompt: 'Grab Port Sol Shipping Manifest',
        triggerHeatLevel: 1,
        dialogue: 'Port security spotted you! Swing north through Everglade Edge to shake the patrol.',
      },
      {
        label: 'Cut north along Everglade Way',
        x: -650,
        z: -20,
        radius: 16,
        requireInCar: true,
      },
      {
        label: 'Enter Café Habana & hand off the manifest to Sofia [E]',
        x: -275.4,
        z: 8.4,
        radius: 6,
        requireInteriorId: 'cafe-habana',
        interiorX: -3.9,
        interiorZ: 3.8,
        interiorRadius: 4.8,
        targetNpcId: 'habana-barista',
        requireInteract: true,
        interactPrompt: 'Deliver Shipping Manifest to Sofia',
        triggerHeatLevel: 0,
      },
    ],
  },
  {
    id: 'neon-dj-escort',
    title: 'After-Hours Dubplate',
    district: 'Ocean Drive',
    category: 'CONTRACT',
    difficulty: 2,
    description: 'Pick up a VIP pass at Hotel Solaire, collect DJ Echo’s rare vinyl inside Sunset Arcade, and deliver it to Club Neon’s DJ booth.',
    startX: 126.5,
    startZ: -62.0,
    startRadius: 5.0,
    timeLimitSec: 0,
    rewardCash: 5200,
    giver: {
      npcId: 'solaire-concierge',
      name: 'Elena',
      role: 'Hotel Solaire Head Concierge',
      locationLabel: 'Inside Hotel Solaire (1F Front Desk)',
      accentColor: '#ffcf5c',
      avatarIndex: 5,
      uniform: 'concierge',
      indoorVenueId: 'hotel-solaire',
      facingYaw: 0,
      greeting: 'Good evening — one of our Penthouse VIP guests has an urgent after-hours courier request.',
      briefing:
        'DJ Echo is holding an unreleased synthwave acetate inside Sunset Arcade up on Neon Blvd. Take this VIP pass, collect the master vinyl from Echo in the arcade back lounge, and rush it to Club Neon’s main DJ booth.',
      intelPrompt: 'Where is Sunset Arcade?',
      intelResponse:
        'Head north up Neon Blvd past Midtown — look for the glowing retro neon marquee on the west sidewalk.',
      acceptLine: 'Here is the VIP Pass — DJ Echo is waiting in the back lounge of Sunset Arcade.',
      inProgressLine: 'Club Neon’s headliner goes on soon — grab the vinyl from DJ Echo and head to Club Neon!',
      replayGreeting: 'Our VIP DJ has another rare acetate transfer if you’d like to earn $5,200.',
    },
    steps: [
      {
        label: 'Enter Hotel Solaire & collect the VIP Pass from Elena at the desk [E]',
        x: 126.5,
        z: -62.0,
        radius: 6,
        requireInteriorId: 'hotel-solaire',
        interiorX: 0,
        interiorZ: 3.5,
        interiorRadius: 5.0,
        targetNpcId: 'solaire-concierge',
        requireInteract: true,
        interactPrompt: 'Collect VIP Club Pass from Elena',
        dialogue: 'Elena: "DJ Echo is holding the vinyl dubplate in the back lounge of Sunset Arcade."',
      },
      {
        label: 'Enter Sunset Arcade & collect the Master Vinyl from DJ Echo [E]',
        x: -4.5,
        z: -245.0,
        radius: 6,
        requireInteriorId: 'neon-arcade',
        interiorX: 15.2,
        interiorZ: -6.8,
        interiorRadius: 4.8,
        targetNpcId: 'arcade-echo',
        requireInteract: true,
        interactPrompt: 'Collect Master Synthwave Dubplate',
        dialogue: 'DJ Echo: "Handle that wax like gold — rush it straight down Neon Blvd to Club Neon!"',
      },
      {
        label: 'Drive south down Neon Blvd to Club Neon',
        x: -20,
        z: -48,
        radius: 15,
        requireInCar: true,
      },
      {
        label: 'Step inside Club Neon & drop the vinyl at the main DJ Booth [E]',
        x: -4.3,
        z: -48.4,
        radius: 6,
        requireInteriorId: 'club-neon',
        interiorX: 0,
        interiorZ: -18.0,
        interiorRadius: 5.2,
        requireInteract: true,
        interactPrompt: 'Deliver Master Vinyl to the DJ Booth',
      },
    ],
  },
  {
    id: 'starlight-circuit',
    title: 'Twin-Causeway Midnight Cup',
    district: 'Starlight Key',
    category: 'RACE',
    difficulty: 2,
    description: 'High-speed offshore island circuit linking North Bay Causeway, Starlight Key, Island Link Bridge, and Key Sol.',
    startX: 152.5,
    startZ: -290,
    startRadius: 5.0,
    timeLimitSec: 135,
    rewardCash: 6000,
    giver: {
      npcId: 'giver-zane',
      name: 'Zane Navarro',
      role: 'Causeway Cup Organizer',
      locationLabel: 'North Ocean Overlook Sidewalk',
      accentColor: '#2cf3ff',
      avatarIndex: 0,
      facingYaw: -Math.PI * 0.5,
      greeting: 'Twin ocean bridges, zero guardrails on the apexes — welcome to the Midnight Cup.',
      briefing:
        'Launch east across North Bay Causeway onto Starlight Key, whip the north hairpin, dive south over the Island Link Bridge onto Key Sol, and rocket back across Key Sol Causeway to Ocean Drive in 135 seconds.',
      intelPrompt: 'How tight is the Island Link Bridge?',
      intelResponse:
        'Two lanes wide over open water — line up straight before you hit the pink neon arches and don’t over-drift mid-span.',
      acceptLine: 'Flag is down! Launch east across North Bay Causeway!',
      inProgressLine: 'Two causeways and two islands — stay pinned to the redline!',
      replayGreeting: 'The twin causeways are clear tonight — ready to defend your Midnight Cup title?',
    },
    steps: [
      { label: 'Launch east across North Bay Causeway', x: 200, z: -380, radius: 15, requireInCar: true },
      { label: 'Sweep Starlight Key North Hairpin', x: 390, z: -440, radius: 16, requireInCar: true },
      { label: 'Cross the Island Link Bridge south onto Key Sol', x: 338, z: -292, radius: 15, requireInCar: true },
      { label: 'Drift around Key Sol South Villa Corner', x: 338, z: -145, radius: 16, requireInCar: true },
      { label: 'Full throttle west across Key Sol Causeway', x: 200, z: -200, radius: 15, requireInCar: true },
      { label: 'Finish north on Ocean Drive', x: 140, z: -290, radius: 16, requireInCar: true },
    ],
  },
  {
    id: 'sunset-ridge-escape',
    title: 'Highland Getaway',
    district: 'Bayview Heights',
    category: 'PURSUIT',
    difficulty: 3,
    description: 'Snatch an encrypted drive on Northline Pkwy under immediate Heat Level 3, rocket down Palmetto Expwy at 110+ MPH, and vanish at Port Sol.',
    startX: -172,
    startZ: -678,
    startRadius: 5.0,
    timeLimitSec: 210,
    rewardCash: 7500,
    giver: {
      npcId: 'giver-cipher',
      name: 'Cipher',
      role: 'Underground Data Broker',
      locationLabel: 'Bayview Observatory Park',
      accentColor: '#ff5e8e',
      avatarIndex: 4,
      uniform: 'security',
      facingYaw: -Math.PI * 0.5,
      greeting: 'Keep your voice low. There’s a live encrypted server blade sitting in a dead-drop up on Northline.',
      briefing:
        'Snatch the encrypted drive at Northline Overlook — fair warning, it triggers an immediate Heat Level 3 scramble. Dive downhill through Sunset Hills, punch 110+ MPH down Palmetto Expressway, shake Heat to zero, and reach Port Sol East Dock.',
      intelPrompt: 'Where can I dump Heat on the west side?',
      intelResponse:
        'Sol Coast Customs Bay is right off Sunset Ridge Dr, or swing into the Airfield Hangar Respray Bay off Palmetto.',
      acceptLine: 'Dead-drop coordinates sent. Grab the drive and outrun the whole metro fleet!',
      inProgressLine: 'Hit 110+ MPH down Palmetto, clear your Heat, and vanish at Port Sol!',
      replayGreeting: 'Another hot blade just surfaced on Northline — ready for a Heat-3 sprint?',
    },
    steps: [
      {
        label: 'Grab the encrypted drive at Northline Park Drop [E]',
        x: -380,
        z: -726,
        radius: 14,
        requireInteract: true,
        interactPrompt: 'Grab Encrypted Drive (Triggers Heat Level 3)',
        triggerHeatLevel: 3,
        dialogue: 'PATROL ALERT! Heat Level 3 active — dive downhill along Sunset Ridge Dr!',
      },
      { label: 'Blast downhill through Sunset Hills', x: -560, z: -470, radius: 16, requireInCar: true },
      {
        label: 'Hit 110+ MPH southbound on Palmetto Expressway',
        x: -740,
        z: -200,
        radius: 16,
        requireInCar: true,
        minSpeedMph: 110,
        dialogue: 'Clear of the highway cameras! Hit a Respray Bay or lose the patrol, then reach Port Sol.',
      },
      {
        label: 'Reach Port Sol East Dock with Zero Heat',
        x: -380,
        z: 258,
        radius: 16,
        requireInCar: true,
        requireZeroHeat: true,
      },
    ],
  },
  {
    id: 'art-heist-recovery',
    title: 'The Stolen Canvas',
    district: 'Wynwood Arts',
    category: 'HEIST',
    difficulty: 2,
    description: 'Brief with André inside Wynwood Gallery, recover a stolen canvas from Starlight Key Helipad under Heat, and return it to the gallery.',
    startX: -186.1,
    startZ: -228.4,
    startRadius: 5.0,
    timeLimitSec: 0,
    rewardCash: 8500,
    giver: {
      npcId: 'wynwood-curator',
      name: 'Curator André',
      role: 'Wynwood Gallery Director',
      locationLabel: 'Inside Wynwood Art Gallery',
      accentColor: '#ffcf5c',
      avatarIndex: 5,
      indoorVenueId: 'wynwood-gallery',
      facingYaw: 0,
      greeting: 'Catastrophe! Our centerpiece Sol Coast canvas vanished overnight — and our hidden GPS tag just pinged offshore!',
      briefing:
        'Smugglers staged the canvas at Starlight Key’s central helipad. Race out across North Bay Causeway, recover the canvas under Heat Level 2, cross back to the mainland, and return it safely right here to my gallery.',
      intelPrompt: 'Why not call Metro Precinct?',
      intelResponse:
        'Their helicopter leaves before patrol paperwork clears! You’re faster — and I’m offering $8,500 out of the gallery insurance fund.',
      acceptLine: 'The tracker pinged at Starlight Key’s central helipad. Recover it before their chopper lands!',
      inProgressLine: 'Starlight Key Helipad — bring that canvas back safely to Wynwood Gallery!',
      replayGreeting: 'Another private collector’s canvas was lifted — care to run recovery again for $8,500?',
    },
    steps: [
      {
        label: 'Enter Wynwood Art Gallery & talk to Curator André [E]',
        x: -186.1,
        z: -228.4,
        radius: 6,
        requireInteriorId: 'wynwood-gallery',
        interiorX: 7.0,
        interiorZ: 7.2,
        interiorRadius: 4.8,
        targetNpcId: 'wynwood-curator',
        requireInteract: true,
        interactPrompt: 'Inspect Missing Artwork with André',
        dialogue: 'André: "The tracker pinged at Starlight Key’s central helipad. Recover it before their chopper lands!"',
      },
      {
        label: 'Drive to Starlight Key Helipad & recover the canvas [E]',
        x: 326,
        z: -384,
        radius: 12,
        requireInteract: true,
        interactPrompt: 'Recover Stolen Sol Coast Canvas',
        triggerHeatLevel: 2,
        dialogue: 'Canvas recovered! Patrol alerted (Heat 2) — race west across North Bay Causeway!',
      },
      {
        label: 'Cross back onto the mainland at North Bay Causeway',
        x: 140,
        z: -380,
        radius: 16,
        requireInCar: true,
      },
      {
        label: 'Return the recovered canvas to André inside Wynwood Gallery [E]',
        x: -186.1,
        z: -228.4,
        radius: 6,
        requireInteriorId: 'wynwood-gallery',
        interiorX: 7.0,
        interiorZ: 7.2,
        interiorRadius: 4.8,
        targetNpcId: 'wynwood-curator',
        requireInteract: true,
        interactPrompt: 'Return Recovered Canvas to André',
        triggerHeatLevel: 0,
      },
    ],
  },
  {
    id: 'coastal-apex-stunt',
    title: 'Sol Coast Stunt Showcase',
    district: 'Everglade Edge',
    category: 'RACE',
    difficulty: 2,
    description: 'Chain three dedicated stunt jump ramps across Everglade Plaza, the Airfield Apron, and South Pier at high speed.',
    startX: -670,
    startZ: -245,
    startRadius: 5.0,
    timeLimitSec: 165,
    rewardCash: 5500,
    giver: {
      npcId: 'giver-roxy',
      name: 'Roxy Steele',
      role: 'Stunt Showcase Director',
      locationLabel: 'Everglade Stunt Plaza Sideline',
      accentColor: '#ff8a3d',
      avatarIndex: 1,
      facingYaw: -Math.PI * 0.5,
      greeting: 'Drones are airborne and cameras are hot — ready to send three steel ramps into orbit?',
      briefing:
        'Chain three signature stunt ramps in 165 seconds at 60+ MPH: Everglade Stunt Plaza right here, the Airfield Apron Lift-Off run along the flight line, and finish huge at 65+ MPH off the South Pier Jetty Jump.',
      intelPrompt: 'Do I need a special car?',
      intelResponse:
        'Any coupe or sports car clears 65 MPH easily — just line up straight 50 meters before each steel deck.',
      acceptLine: 'Cameras rolling! Launch the Everglade ramp right behind me at 60+ MPH!',
      inProgressLine: 'Hit every ramp above target speed — finish big on South Pier!',
      replayGreeting: 'Want to film an even bigger stunt reel for another $5,500?',
    },
    steps: [
      { label: 'Launch the Everglade Stunt Plaza ramp at 60+ MPH', x: -695, z: -245, radius: 14, requireInCar: true, minSpeedMph: 60 },
      { label: 'Send it off the Airfield Apron Lift-Off at 60+ MPH', x: -842, z: -242, radius: 14, requireInCar: true, minSpeedMph: 60 },
      { label: 'Finish big on the South Pier Jetty Jump at 65+ MPH', x: 215, z: 160, radius: 15, requireInCar: true, minSpeedMph: 65 },
    ],
  },
  {
    id: 'emerald-casino-score',
    title: 'Emerald Royale High-Stakes',
    district: 'Starlight Key',
    category: 'HEIST',
    difficulty: 3,
    description: 'Plan the score with Producer Nova, pull patrol shift logs from Metro Precinct, hit Emerald Royale Casino Cage, blast down Sol Airfield at 125+ MPH, and stash the haul on Key Sol.',
    startX: 273.5,
    startZ: -405.0,
    startRadius: 5.0,
    timeLimitSec: 0,
    rewardCash: 15000,
    giver: {
      npcId: 'studio-nova',
      name: 'Producer Nova',
      role: 'Mastermind & Studio Mogul',
      locationLabel: 'Inside Starlight Sound Studio',
      accentColor: '#46f7b4',
      avatarIndex: 2,
      indoorVenueId: 'starlight-studio',
      facingYaw: 0,
      greeting: 'Close the studio door. I’ve mapped the biggest payout in Sol Coast — $15,000 straight out of Emerald Cay.',
      briefing:
        'Copy metro patrol shift logs inside Sol Coast Metro Precinct, cross Emerald Causeway to crack The Emerald Royale Casino Cashier Cage, punch 125+ MPH down Sol Airfield Executive Runway under Heat 3, clear Heat at the Airfield Hangar Bay, and stash the score at Key Sol Safehouse.',
      intelPrompt: 'That’s a coast-to-coast run — any advice?',
      intelResponse:
        'Take an exotic coupe for the Airfield runway 125 MPH gate, then pull straight into Pilot Ace’s Hangar Respray Bay to wipe Heat Level 3 cleanly.',
      acceptLine: 'Emerald Cay’s Reserve Cage moves $15K in chips tonight. Grab patrol schedules from Metro Precinct first.',
      inProgressLine: 'Metro Precinct logs, Emerald Casino Cage, 125+ MPH Airfield run, then Key Sol Safehouse!',
      replayGreeting: 'Emerald Royale restocked the high-roller cage. Ready to run the biggest score in town again?',
    },
    steps: [
      {
        label: 'Enter Starlight Sound Studio & brief with Producer Nova [E]',
        x: 273.5,
        z: -405.0,
        radius: 6,
        requireInteriorId: 'starlight-studio',
        interiorX: 0,
        interiorZ: -3.4,
        interiorRadius: 4.8,
        targetNpcId: 'studio-nova',
        requireInteract: true,
        interactPrompt: 'Brief with Producer Nova on Emerald Royale',
        dialogue: 'Nova: "Emerald Cay’s Reserve Cage moves $15K in chips tonight. Grab patrol schedules from Metro Precinct first."',
      },
      {
        label: 'Enter Sol Coast Metro Precinct & copy dispatch shift logs [E]',
        x: -215.5,
        z: -155.0,
        radius: 6,
        requireInteriorId: 'sol-precinct',
        interiorX: 0,
        interiorZ: -9.8,
        interiorRadius: 4.8,
        requireInteract: true,
        interactPrompt: 'Copy Patrol Shift Logs from Dispatch',
        dialogue: 'Nova (Radio): "Shift window is open! Cross Emerald Causeway and hit The Emerald Royale Cashier Cage."',
      },
      {
        label: 'Enter The Emerald Royale Casino & crack the Cashier Cage [E]',
        x: 483.5,
        z: -200.0,
        radius: 6,
        requireInteriorId: 'emerald-casino',
        interiorX: 16.8,
        interiorZ: -11.6,
        interiorRadius: 5.0,
        requireInteract: true,
        interactPrompt: 'Crack Emerald Royale Cashier Cage',
        triggerHeatLevel: 3,
        dialogue: 'CASINO ALARM! Heat Level 3 — rocket west across the city and hit 125+ MPH on Sol Airfield Runway!',
      },
      {
        label: 'Hit 125+ MPH down Sol Coast Airfield Executive Runway',
        x: -1022,
        z: -410,
        radius: 18,
        requireInCar: true,
        minSpeedMph: 125,
        dialogue: 'Pilot Ace (Radio): "Pull into our Hangar Respray Bay to shake the heat, then head to Key Sol!"',
      },
      {
        label: 'Clear Heat at Sol Airfield Hangar Bay (Zero Heat required)',
        x: -828,
        z: -290,
        radius: 15,
        requireInCar: true,
        requireZeroHeat: true,
      },
      {
        label: 'Stash the Emerald Royale haul at Key Sol Villa Safehouse [E]',
        x: 273.5,
        z: -222.0,
        radius: 6,
        requireInteriorId: 'keysol-safehouse',
        interiorX: 0,
        interiorZ: -5.5,
        interiorRadius: 4.8,
        targetNpcId: 'safehouse-mina',
        requireInteract: true,
        interactPrompt: 'Stash Emerald Royale Score',
        triggerHeatLevel: 0,
        dialogue: 'Nova (Radio): "Legendary island score — $15,000 wired to your account!"',
      },
    ],
  },
  {
    id: 'runway-extraction',
    title: 'Runway Midnight Extraction',
    district: 'Sol Coast Airfield',
    category: 'SMUGGLER',
    difficulty: 3,
    description: 'Brief with Pilot Ace inside Sol Airfield Hangar, hit 130+ MPH on the runway, grab cargo at Port Sol, and deliver to Marina Cove Yacht Club.',
    startX: -814.5,
    startZ: -380.0,
    startRadius: 5.0,
    timeLimitSec: 220,
    rewardCash: 9000,
    giver: {
      npcId: 'hangar-ace',
      name: 'Pilot Ace',
      role: 'Private Charter Captain',
      locationLabel: 'Inside Sol Airfield Private Hangar',
      accentColor: '#2cf3ff',
      avatarIndex: 0,
      indoorVenueId: 'port-hangar',
      facingYaw: 0,
      greeting: 'Turboprops are spooling down, which means my land-side courier needs to move fast.',
      briefing:
        'Test your top gear down our 320m Executive Runway at 130+ MPH, snag the charter cargo crate at Port Sol under Heat Level 2, and deliver it straight to Captain Vega inside Marina Cove Yacht Club.',
      intelPrompt: 'Can any car hit 130 MPH on the runway?',
      intelResponse:
        'Start from the south threshold at z = -220 and stay flat-out north — our runway is 320 meters of pure dead-flat asphalt.',
      acceptLine: 'Warm up the engine down the north runway at 130+ MPH, then grab the crate at Port Sol.',
      inProgressLine: '130+ MPH on the runway, Port Sol cargo crate, then Captain Vega at Marina Yacht Club!',
      replayGreeting: 'Another midnight charter crate just cleared customs — ready for another $9,000 extraction?',
    },
    steps: [
      {
        label: 'Enter Sol Airfield Private Hangar & meet Pilot Ace [E]',
        x: -814.5,
        z: -380.0,
        radius: 6,
        requireInteriorId: 'port-hangar',
        interiorX: -2.6,
        interiorZ: -5.8,
        interiorRadius: 4.8,
        targetNpcId: 'hangar-ace',
        requireInteract: true,
        interactPrompt: 'Accept Extraction Flight Orders from Pilot Ace',
        dialogue: 'Pilot Ace: "Warm up the engine down the north runway at 130+ MPH, then grab the crate at Port Sol."',
      },
      {
        label: 'Blast north down the Executive Runway at 130+ MPH',
        x: -1022,
        z: -470,
        radius: 16,
        requireInCar: true,
        minSpeedMph: 130,
      },
      {
        label: 'Grab the charter cargo case at Port Sol [E]',
        x: -470,
        z: 244,
        radius: 13,
        requireInteract: true,
        interactPrompt: 'Secure Charter Cargo Crate',
        triggerHeatLevel: 2,
        dialogue: 'Harbor patrol alerted (Heat 2)! Race east to Marina Cove Yacht Club!',
      },
      {
        label: 'Deliver the cargo to Captain Vega inside Marina Yacht Club [E]',
        x: -35.5,
        z: 115.0,
        radius: 6,
        requireInteriorId: 'marina-charter',
        interiorX: -5.2,
        interiorZ: 1.8,
        interiorRadius: 4.8,
        targetNpcId: 'marina-vega',
        requireInteract: true,
        interactPrompt: 'Deliver Charter Cargo to Captain Vega',
        triggerHeatLevel: 0,
      },
    ],
  },
  {
    id: 'precinct-evidence-run',
    title: 'Civic Evidence Recovery',
    district: 'Biscayne Civic & Medical',
    category: 'PURSUIT',
    difficulty: 2,
    description: 'Take Detective Morales’s lead at Metro Precinct, recover missing evidence in Bayview Park under Heat, and secure it at Biscayne Medical.',
    startX: -215.5,
    startZ: -155.0,
    startRadius: 5.0,
    timeLimitSec: 200,
    rewardCash: 8000,
    giver: {
      npcId: 'precinct-morales',
      name: 'Detective Morales',
      role: 'Metro Major Crimes',
      locationLabel: 'Inside Sol Coast Metro Precinct',
      accentColor: '#5cb3ff',
      avatarIndex: 3,
      uniform: 'security',
      indoorVenueId: 'sol-precinct',
      facingYaw: 0,
      greeting: 'Good timing. A crucial toxicology case disappeared in transit — and I need an off-the-books recovery.',
      briefing:
        'Recover the missing lab briefcase stashed in Bayview Observatory Park. Rival interceptors will spike your tracker to Heat Level 2 the moment you grab it — race straight south and hand the sealed case to Dr. Lin inside Biscayne Coastal Medical.',
      intelPrompt: 'Where is Biscayne Medical Center?',
      intelResponse:
        'Just one block south of this precinct on Wynwood Blvd! Once you step inside Dr. Lin’s doors, the pursuit drops off.',
      acceptLine: 'The missing lab case was stashed at Bayview Observatory Park. Grab it fast!',
      inProgressLine: 'Get the evidence briefcase from Bayview Park and hand it directly to Dr. Lin!',
      replayGreeting: 'We have another priority lab transfer from Bayview Park if you want $8,000.',
    },
    steps: [
      {
        label: 'Enter Sol Coast Metro Precinct & talk to Detective Morales [E]',
        x: -215.5,
        z: -155.0,
        radius: 6,
        requireInteriorId: 'sol-precinct',
        interiorX: -2.0,
        interiorZ: -5.4,
        interiorRadius: 4.8,
        targetNpcId: 'precinct-morales',
        requireInteract: true,
        interactPrompt: 'Get Recovery Lead from Detective Morales',
        dialogue: 'Morales: "The missing lab case was stashed at Bayview Observatory Park. Grab it fast!"',
      },
      {
        label: 'Recover the evidence briefcase at Bayview Observatory Park [E]',
        x: -155,
        z: -695,
        radius: 12,
        requireInteract: true,
        interactPrompt: 'Recover Missing Lab Evidence Case',
        triggerHeatLevel: 2,
        dialogue: 'Rival interceptors flagged the beacon (Heat 2)! Race south to Biscayne Coastal Medical!',
      },
      {
        label: 'Deliver the case to Dr. Lin inside Biscayne Medical Center [E]',
        x: -215.5,
        z: -65.0,
        radius: 6,
        requireInteriorId: 'biscayne-med',
        interiorX: 0,
        interiorZ: -6.8,
        interiorRadius: 4.8,
        targetNpcId: 'med-drlin',
        requireInteract: true,
        interactPrompt: 'Hand Evidence Case to Dr. Lin',
        triggerHeatLevel: 0,
      },
    ],
  },
  {
    id: 'triple-island-cup',
    title: 'Three-Island Ocean Marathon',
    district: 'Emerald Cay',
    category: 'RACE',
    difficulty: 3,
    description: 'High-speed ocean highway marathon linking Key Sol, Emerald Cay, Starlight Key, and all three neon causeway bridges.',
    startX: 154.5,
    startZ: -156,
    startRadius: 5.0,
    timeLimitSec: 160,
    rewardCash: 9500,
    giver: {
      npcId: 'giver-rhea',
      name: 'Capt. Rhea Castillo',
      role: 'Tri-Island Grand Steward',
      locationLabel: 'Ocean Drive Causeway Overlook',
      accentColor: '#46f7b4',
      avatarIndex: 2,
      facingYaw: -Math.PI * 0.5,
      greeting: 'All three islands — Key Sol, Emerald Cay, and Starlight Key — one non-stop ocean highway marathon.',
      briefing:
        'Cross Key Sol Causeway east, fly across Emerald Causeway around the Emerald Cay Casino Straight, loop north over the Island Link Bridge to Starlight Key’s North Point, and sprint west over North Bay Causeway to the Ocean Drive finish inside 160 seconds.',
      intelPrompt: 'What’s the biggest trap on the marathon?',
      intelResponse:
        'The Emerald Cay east straight tempts you to stay flat-out — brake early before turning back west to catch the Island Link Bridge!',
      acceptLine: 'Three bridges, three islands, $9,500 on the line — GO!',
      inProgressLine: 'Hit Key Sol, Emerald Cay, Starlight Key, and finish back on Ocean Drive!',
      replayGreeting: 'Ready to defend the Three-Island Ocean Marathon crown?',
    },
    steps: [
      { label: 'Cross Key Sol Causeway eastbound', x: 200, z: -200, radius: 16, requireInCar: true },
      { label: 'Fly east across Emerald Causeway onto Emerald Cay', x: 403, z: -200, radius: 16, requireInCar: true },
      { label: 'Sweep Emerald Cay East Casino Straight', x: 596, z: -200, radius: 16, requireInCar: true },
      { label: 'Cut north over the Island Link Bridge to Starlight Key', x: 338, z: -292, radius: 16, requireInCar: true },
      { label: 'Apex Starlight Key North Point', x: 390, z: -440, radius: 16, requireInCar: true },
      { label: 'Sprint west over North Bay Causeway to Ocean Drive finish', x: 140, z: -380, radius: 16, requireInCar: true },
    ],
  },
  {
    id: 'surf-iron-triathlon',
    title: 'Sol Beach Iron Challenge',
    district: 'Ocean Drive',
    category: 'EXPLORE',
    difficulty: 1,
    description: 'Check in with Coach Darius at Sol Beach Iron & Surf Club, then sprint the boardwalk, golden dunes, and South Pier on foot.',
    startX: 124.5,
    startZ: 115.0,
    startRadius: 5.0,
    timeLimitSec: 0,
    rewardCash: 4800,
    giver: {
      npcId: 'gym-darius',
      name: 'Coach Darius',
      role: 'Surf & Iron Performance Coach',
      locationLabel: 'Inside Sol Beach Iron & Surf Club',
      accentColor: '#ffcf5c',
      avatarIndex: 3,
      indoorVenueId: 'ocean-gym',
      facingYaw: 0,
      greeting: 'No sports cars allowed on this one — pure coastal grit and cardio!',
      briefing:
        'Sprint north on foot to the Boardwalk Espresso Stand, cut east over the North Sol Beach Golden Dunes, and finish strong all the way out at South Pier Lighthouse Pavilion for a $4,800 club sponsor prize.',
      intelPrompt: 'Can I grab a Sprint Turbo before running?',
      intelResponse:
        'Smart thinking — grab my $20 Day Pass right here and you’ll get a 40-second Coastal Sprint Turbo to fly down the beach!',
      acceptLine: 'Clock is rolling! Sprint north on the boardwalk, hit the dunes, and finish at South Pier!',
      inProgressLine: 'Boardwalk Espresso Stand, North Dunes, then South Pier Lighthouse — all on foot!',
      replayGreeting: 'Ready for another round of the Sol Beach Iron Challenge?',
    },
    steps: [
      {
        label: 'Enter Sol Beach Iron & Surf Club & check in with Coach Darius [E]',
        x: 124.5,
        z: 115.0,
        radius: 6,
        requireInteriorId: 'ocean-gym',
        interiorX: -2.4,
        interiorZ: -7.4,
        interiorRadius: 4.8,
        targetNpcId: 'gym-darius',
        requireInteract: true,
        interactPrompt: 'Start Iron Challenge with Coach Darius',
        dialogue: 'Coach Darius: "Clock is rolling! Sprint north on the boardwalk, hit the dunes, and finish at South Pier!"',
      },
      { label: 'Sprint north to the Boardwalk Espresso Stand on foot', x: 158, z: -25, radius: 10, requireOnFoot: true },
      { label: 'Cut east onto the North Sol Beach Dunes on foot', x: 186, z: -82, radius: 10, requireOnFoot: true },
      { label: 'Finish on foot at South Pier Lighthouse Pavilion', x: 268, z: 160, radius: 11, requireOnFoot: true },
    ],
  },
  {
    id: 'platinum-master-tape',
    title: 'Starlight Platinum Master',
    district: 'Emerald Cay',
    category: 'CONTRACT',
    difficulty: 2,
    description: 'Collect Producer Nova’s unreleased master reel from Starlight Sound Studio, rocket across North Bay Causeway, and drop it at Club Neon.',
    startX: 483.5,
    startZ: -200.0,
    startRadius: 5.0,
    timeLimitSec: 190,
    rewardCash: 7200,
    giver: {
      npcId: 'casino-camila',
      name: 'Croupier Camila',
      role: 'Emerald Royale High-Roller Host',
      locationLabel: 'Inside The Emerald Royale Casino',
      accentColor: '#46f7b4',
      avatarIndex: 5,
      indoorVenueId: 'emerald-casino',
      facingYaw: 0,
      greeting: 'Between roulette spins, one of our VIP record executives asked me to find a fearless driver.',
      briefing:
        'Pick up Producer Nova’s unreleased Platinum Master Reel inside Starlight Sound Studio, blast west across North Bay Causeway at 105+ MPH, and deliver it directly to Club Neon’s DJ Booth inside 190 seconds.',
      intelPrompt: 'Can I also play roulette while I’m here?',
      intelResponse:
        'Always! Place a $100 wager at my Emerald Royale table anytime for a shot at the $500 Emerald Zero jackpot.',
      acceptLine: 'Nova has the Platinum Master waiting on Starlight Key — get it to Club Neon before midnight!',
      inProgressLine: 'Starlight Sound Studio for the master reel, 105+ MPH over North Bay Causeway, then Club Neon!',
      replayGreeting: 'Another VIP master tape courier job just opened up — care to spin the streets for $7,200?',
    },
    steps: [
      {
        label: 'Enter Starlight Sound Studio & collect the Platinum Master Reel [E]',
        x: 273.5,
        z: -405.0,
        radius: 6,
        requireInteriorId: 'starlight-studio',
        interiorX: 0,
        interiorZ: -3.4,
        interiorRadius: 4.8,
        targetNpcId: 'studio-nova',
        requireInteract: true,
        interactPrompt: 'Collect Platinum Master Reel from Nova',
        dialogue: 'Nova: "That master reel debuts at Club Neon in 3 minutes — hit 105+ MPH across North Bay Causeway!"',
      },
      {
        label: 'Blast west across North Bay Causeway at 105+ MPH',
        x: 200,
        z: -380,
        radius: 16,
        requireInCar: true,
        minSpeedMph: 105,
      },
      {
        label: 'Enter Club Neon & drop the Platinum Master at the DJ Booth [E]',
        x: -4.3,
        z: -48.4,
        radius: 6,
        requireInteriorId: 'club-neon',
        interiorX: 0,
        interiorZ: -18.0,
        interiorRadius: 5.2,
        requireInteract: true,
        interactPrompt: 'Deliver Platinum Master Reel to DJ Booth',
      },
    ],
  },
];

export const MISSIONS: MissionDef[] = [...CORE_MISSIONS, ...EXTRA_MISSIONS, ...EXPANSION_MISSIONS];

const MISSION_BY_GIVER_NPC_ID = new Map<string, MissionDef>(
  MISSIONS.map((m) => [m.giver.npcId, m]),
);

export type QuestMarkerState = 'available' | 'replayable' | 'in_progress' | 'turn_in' | 'none';

export interface ActiveMissionState {
  def: MissionDef;
  stepIndex: number;
  elapsedSec: number;
  remainingSec: number;
}

export interface MissionUpdateEvent {
  type: 'step' | 'complete' | 'fail' | 'hint';
  message: string;
  rewardCash?: number;
  missionId?: string;
  completionSec?: number;
  setHeatLevel?: 0 | 1 | 2 | 3 | 4 | 5;
}

export class MissionManager {
  public active: ActiveMissionState | null = null;
  public completedIds = new Set<string>();
  public bestTimes: Record<string, number> = Object.create(null);
  public trackedMissionId: string | null = null;

  public setBestTime(id: string, sec: number): void {
    if (
      typeof sec !== 'number' ||
      !Number.isFinite(sec) ||
      sec <= 0 ||
      !MISSIONS.some((m) => m.id === id)
    ) {
      return;
    }
    this.bestTimes[id] = Number(sec.toFixed(1));
  }

  public startMission(
    id: string,
    opts?: { acceptedFromNpcId?: string },
  ): MissionDef | null {
    const def = MISSIONS.find((m) => m.id === id);
    if (!def) return null;
    // If accepted directly from the same indoor NPC who is Step 0's briefing target,
    // advance straight to Step 1 so the player never has to press [E] twice on the same character!
    let initialStep = 0;
    if (
      opts?.acceptedFromNpcId &&
      def.steps.length > 1 &&
      def.steps[0].targetNpcId === opts.acceptedFromNpcId
    ) {
      initialStep = 1;
    }
    this.active = {
      def,
      stepIndex: initialStep,
      elapsedSec: 0,
      remainingSec: def.timeLimitSec,
    };
    this.trackedMissionId = null;
    return def;
  }

  public cancelMission(): MissionDef | null {
    if (!this.active) return null;
    const def = this.active.def;
    this.active = null;
    return def;
  }

  /** Finds a mission given by an indoor venue NPC (by Indoor NPC ID). */
  public findMissionByIndoorNpc(npcId: string): MissionDef | null {
    return MISSIONS.find((m) => m.giver.indoorVenueId && m.giver.npcId === npcId) ?? null;
  }

  /** Finds an outdoor sidewalk/plaza Mission Giver NPC within conversation range. */
  public findNearbyOutdoorGiver(x: number, z: number): MissionDef | null {
    let best: MissionDef | null = null;
    let bestDist = Infinity;
    for (const m of MISSIONS) {
      if (m.giver.indoorVenueId) continue;
      const d = distXZ(x, z, m.startX, m.startZ);
      if (d <= m.startRadius && d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    return best;
  }

  /** Legacy helper retained for tests: finds nearest outdoor mission giver within startRadius when no mission is active. */
  public findNearbyStartBeacon(x: number, z: number): MissionDef | null {
    if (this.active) return null;
    return this.findNearbyOutdoorGiver(x, z);
  }

  /** Computes the classic RPG overhead marker state (! / ? / ✓) for any NPC ID (indoor or outdoor). */
  public getNpcQuestMarkerState(npcId: string): QuestMarkerState {
    if (this.active) {
      const step = this.active.def.steps[this.active.stepIndex];
      if (step.targetNpcId === npcId) {
        return 'turn_in';
      }
      if (this.active.def.giver.npcId === npcId) {
        return 'in_progress';
      }
      return 'none';
    }
    const offered = MISSION_BY_GIVER_NPC_ID.get(npcId);
    if (!offered) return 'none';
    return this.completedIds.has(offered.id) ? 'replayable' : 'available';
  }

  public trackNearestMission(x: number, z: number): MissionDef | null {
    const uncompleted = MISSIONS.filter((m) => !this.completedIds.has(m.id));
    const pool = uncompleted.length > 0 ? uncompleted : MISSIONS;
    let best: MissionDef | null = null;
    let bestDist = Infinity;
    for (const m of pool) {
      const d = distXZ(x, z, m.startX, m.startZ);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    this.trackedMissionId = best ? best.id : null;
    return best;
  }

  public getCurrentTarget(activeInteriorId?: InteriorId | null): {
    x: number;
    z: number;
    label: string;
    isActiveObjective: boolean;
    isIndoorTarget?: boolean;
  } | null {
    if (this.active) {
      const step = this.active.def.steps[this.active.stepIndex];
      if (
        step.requireInteriorId &&
        activeInteriorId === step.requireInteriorId &&
        step.interiorX !== undefined &&
        step.interiorZ !== undefined
      ) {
        return {
          x: step.interiorX,
          z: step.interiorZ,
          label: step.label,
          isActiveObjective: true,
          isIndoorTarget: true,
        };
      }
      return { x: step.x, z: step.z, label: step.label, isActiveObjective: true };
    }
    if (this.trackedMissionId) {
      const m = MISSIONS.find((d) => d.id === this.trackedMissionId);
      if (m) {
        if (m.giver.indoorVenueId && activeInteriorId === m.giver.indoorVenueId) {
          const venue = INTERIORS.find((v) => v.id === m.giver.indoorVenueId);
          const npc = venue?.npcs.find((n) => n.id === m.giver.npcId);
          if (npc) {
            return {
              x: npc.x,
              z: npc.z,
              label: `Talk to ${m.giver.name}: ${m.title}`,
              isActiveObjective: false,
              isIndoorTarget: true,
            };
          }
        }
        return {
          x: m.startX,
          z: m.startZ,
          label: `${m.giver.name}: ${m.title}`,
          isActiveObjective: false,
        };
      }
    }
    return null;
  }

  public getInteractPrompt(
    playerX: number,
    playerZ: number,
    vehicleId: string | null,
    activeInteriorId: InteriorId | null = null,
    heatLevel = 0,
    playerY = 0,
    floor = 0,
  ): string | null {
    if (!this.active) return null;
    const step = this.active.def.steps[this.active.stepIndex];
    if (!step.requireInteract) return null;
    if (step.requireInteriorId) {
      if (activeInteriorId !== step.requireInteriorId || (step.interiorFloor !== undefined && step.interiorFloor !== floor)) return null;
      const ix = step.interiorX ?? 0;
      const iz = step.interiorZ ?? 0;
      const ir = step.interiorRadius ?? 4.2;
      if (distXZ(playerX, playerZ, ix, iz) <= ir) {
        return step.interactPrompt ?? step.label;
      }
      return null;
    }
    if (activeInteriorId || (step.minY !== undefined && playerY < step.minY)) return null;
    if (step.requireOnFoot && vehicleId !== null) return null;
    if (step.requireInCar && vehicleId === null) return null;
    if (step.requireZeroHeat && heatLevel > 0) return 'Lose City Heat first (hit a Respray Bay or evade patrol)';
    if (distXZ(playerX, playerZ, step.x, step.z) <= step.radius) {
      return step.interactPrompt ?? step.label;
    }
    return null;
  }

  public update(
    dt: number,
    playerX: number,
    playerZ: number,
    vehicleId: string | null,
    ctx?: MissionUpdateContext,
  ): MissionUpdateEvent | null {
    if (!this.active) return null;

    this.active.elapsedSec += dt;
    if (this.active.def.timeLimitSec > 0) {
      this.active.remainingSec -= dt;
      if (this.active.remainingSec <= 0) {
        const failedTitle = this.active.def.title;
        this.active = null;
        return {
          type: 'fail',
          setHeatLevel: 0,
          message: `${failedTitle} — Time expired! Speak to the contact again to retry.`,
        };
      }
    }

    const step = this.active.def.steps[this.active.stepIndex];
    const activeInteriorId = ctx?.activeInteriorId ?? null;

    let inRange = false;
    if (step.requireInteriorId) {
      if (activeInteriorId !== step.requireInteriorId) return null;
      const ix = step.interiorX ?? 0;
      const iz = step.interiorZ ?? 0;
      const ir = step.interiorRadius ?? 4.2;
      inRange = distXZ(playerX, playerZ, ix, iz) <= ir && (step.interiorFloor === undefined || step.interiorFloor === (ctx?.floor ?? 0));
    } else {
      if (activeInteriorId !== null) return null;
      inRange = distXZ(playerX, playerZ, step.x, step.z) <= step.radius && (step.minY === undefined || (ctx?.playerY ?? 0) >= step.minY);
    }

    if (inRange) {
      if (step.requireOnFoot && vehicleId !== null) {
        return null;
      }
      if (step.requireInCar && vehicleId === null) {
        return null;
      }
      if (step.requireVehicleId && vehicleId !== step.requireVehicleId) {
        return null;
      }
      if (step.requireInteract && !ctx?.interactPressed) {
        return null;
      }
      if (step.minSpeedMph !== undefined && (ctx?.speedMph ?? 0) < step.minSpeedMph) {
        return null;
      }
      if (step.requireZeroHeat && (ctx?.heatLevel ?? 0) > 0) {
        return null;
      }

      this.active.stepIndex += 1;
      if (this.active.stepIndex >= this.active.def.steps.length) {
        const def = this.active.def;
        const sec = Number(this.active.elapsedSec.toFixed(1));
        this.completedIds.add(def.id);
        if (this.bestTimes[def.id] === undefined || sec < this.bestTimes[def.id]) {
          this.bestTimes[def.id] = sec;
        }
        this.active = null;
        return {
          type: 'complete',
          missionId: def.id,
          rewardCash: def.rewardCash,
          completionSec: sec,
          setHeatLevel: step.triggerHeatLevel ?? 0,
          message: step.dialogue
            ? `${step.dialogue} — Mission Complete: ${def.title} (+$${def.rewardCash.toLocaleString()})`
            : `Mission Complete: ${def.title} (+$${def.rewardCash.toLocaleString()})`,
        };
      }

      const nextStep = this.active.def.steps[this.active.stepIndex];
      return {
        type: 'step',
        setHeatLevel: step.triggerHeatLevel,
        message: step.dialogue ?? `Objective reached! Next: ${nextStep.label}`,
      };
    }

    return null;
  }
}

export interface MissionBeaconRenderer {
  root: THREE.Group;
  /** `player` is in the venue's own coordinates when indoors. */
  update: (elapsed: number, manager: MissionManager, activeInteriorId?: InteriorId | null, player?: { x: number; z: number }) => void;
}

/**
 * Renders ONLY active mission objective waypoints (gold driving/checkpoint ring outdoors
 * and compact warm gold waypoint ring indoors). Mission Giver NPCs themselves are rendered
 * by MissionNpcRenderer with floating classic RPG `!` / `?` overhead quest markers instead
 * of giant street-blocking laser pillars!
 */
export function createMissionBeacons(scene: THREE.Scene): MissionBeaconRenderer {
  const root = new THREE.Group();

  const makeBeacon = (colorHex: number, radius: number, height: number): THREE.Group => {
    const g = new THREE.Group();
    const beamMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.5, radius * 0.68, height, 18, 1, true), beamMat);
    beam.position.y = height * 0.5;
    g.add(beam);

    const ringMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(new THREE.RingGeometry(radius * 0.72, radius * 0.95, 28), ringMat);
    ring.rotation.x = -Math.PI * 0.5;
    ring.position.y = 0.2;
    g.add(ring);

    const gemMat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: 1.15,
      roughness: 0.2,
    });
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.95, 0), gemMat);
    gem.position.y = 3.2;
    g.add(gem);

    return g;
  };

  // Active objective gold checkpoint beacon + compact indoor objective ring
  const activeBeacon = makeBeacon(0xffcf5c, 4.8, 52);
  activeBeacon.visible = false;
  root.add(activeBeacon);

  const indoorBeacon = makeBeacon(0xffcf5c, 1.15, 2.6);
  indoorBeacon.visible = false;
  indoorBeacon.children[2].scale.setScalar(0.24);
  root.add(indoorBeacon);

  // Subtle GPS highlight ring when tracking an unstarted mission from the Quest Journal
  const trackedRing = makeBeacon(0x2cf3ff, 2.2, 26);
  trackedRing.visible = false;
  root.add(trackedRing);

  scene.add(root);

  return {
    root,
    update(elapsed: number, manager: MissionManager, activeInteriorId: InteriorId | null = null, player?: { x: number; z: number }) {
      const pulse = 1 + Math.sin(elapsed * 3.5) * 0.1;

      if (manager.active) {
        trackedRing.visible = false;
        const step = manager.active.def.steps[manager.active.stepIndex];
        if (
          step.requireInteriorId &&
          activeInteriorId === step.requireInteriorId &&
          step.interiorX !== undefined &&
          step.interiorZ !== undefined
        ) {
          const venue = INTERIORS.find((v) => v.id === step.requireInteriorId);
          activeBeacon.visible = false;
          if (venue) {
            const floor = step.interiorFloor ?? 0, wp = interiorLocalToWorld(venue, step.interiorX, INTERIOR_ORIGIN_Y + floor * FLOOR_STRIDE_Y, step.interiorZ, floor);
            indoorBeacon.visible = true;
            indoorBeacon.position.set(wp.x, wp.y, wp.z);
            const gem = indoorBeacon.children[2];
            gem.rotation.y = elapsed * 3.4;
            gem.position.y = 2.2 + Math.sin(elapsed * 4.0) * 0.08;
            // Once the player is there, only the ring on the floor stays, so nothing hides who they came to see.
            const arrived = player !== undefined && Math.hypot(player.x - step.interiorX, player.z - step.interiorZ) < 2.4;
            gem.visible = !arrived;
            indoorBeacon.children[0].visible = !arrived;
            indoorBeacon.children[1].scale.set(pulse, pulse, 1);
          } else {
            indoorBeacon.visible = false;
          }
        } else {
          indoorBeacon.visible = false;
          activeBeacon.visible = activeInteriorId === null;
          if (activeBeacon.visible) {
            activeBeacon.position.set(step.x, getGroundHeight(step.x, step.z, step.minY === undefined ? undefined : step.minY + 1.6), step.z);
            const gem = activeBeacon.children[2];
            gem.rotation.y = elapsed * 3.0;
            gem.position.y = 4.0 + Math.sin(elapsed * 3.6) * 0.55;
            activeBeacon.children[1].scale.set(pulse, pulse, 1);
          }
        }
      } else {
        activeBeacon.visible = false;
        indoorBeacon.visible = false;
        if (manager.trackedMissionId && activeInteriorId === null) {
          const m = MISSIONS.find((d) => d.id === manager.trackedMissionId);
          if (m) {
            trackedRing.visible = true;
            trackedRing.position.set(m.startX, getGroundHeight(m.startX, m.startZ), m.startZ);
            const gem = trackedRing.children[2];
            gem.rotation.y = elapsed * 2.4;
            gem.position.y = 3.0 + Math.sin(elapsed * 3.0) * 0.35;
            trackedRing.children[1].scale.set(pulse, pulse, 1);
          } else {
            trackedRing.visible = false;
          }
        } else {
          trackedRing.visible = false;
        }
      }
    },
  };
}
