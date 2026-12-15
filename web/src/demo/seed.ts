import type { DemoBusiness } from './data'
import { scenario } from './scenario'

function northline() {
  const { business, at, product, stock, client, location, archive, order } = scenario(1, 'Northline Supply', '503', [
    'mina@northline.example', 'leo@northline.example', 'inez@northline.example', 'sam@northline.example',
  ])
  const book = product('NB-101', 'Field Notebook', 'Paper goods', 1200, 450, 15, 120, 'A5 dot grid, 160 pages with a kraft cover.')
  const pen = product('PN-204', 'Brass Pen', 'Writing tools', 1800, 800, 6, 40, 'Refillable black ballpoint in a gift sleeve.')
  const planner = product('PL-307', 'Desk Planner', 'Paper goods', 2200, 920, 4, 18, 'Undated weekly planner with tear-off pages.')
  const pouch = product('PC-405', 'Canvas Pouch', 'Accessories', 1600, 645, 8, 45, 'Zip pouch for pens and charging cables.')
  const tray = product('ST-010', 'Desk Tray', 'Accessories', 2400, 1050, 3, 6, 'Discontinued walnut letter tray.')
  const markers = product('MK-114', 'Workshop Markers', 'Writing tools', 950, 410, 10, 55, 'Pack of four dry-erase markers.')
  const stand = product('LS-220', 'Folding Laptop Stand', 'Desk equipment', 6400, 3250, 5, 24, 'Adjustable aluminum stand for 13–16 inch laptops.')
  const labels = product('LB-009', 'Shipping Labels', 'Paper goods', 750, 280, 12, 85, 'Roll of 250 thermal labels.')
  product('CB-111', 'Cable Clips', 'Accessories', 650, 220, 8, 42, 'Six reusable silicone clips per pack.')

  const harbor = client(96, 'Harbor Table Restaurants', 'Jordan Lee', 'accounts@harbortable.example',
    '24 Market Street, Suite 200\nPortland, OR 97201', 'Send branch invoices to purchasing and the local manager.', 'purchasing@harbortable.example')
  const pearl = location(95, harbor, 'Pearl District', 'Morgan Ellis', 'pearl@harbortable.example',
    '1140 NW Harbor Avenue\nPortland, OR 97209', 'Deliver before lunch service.', 'pearl-orders@harbortable.example')
  const sellwood = location(94, harbor, 'Sellwood', 'Casey Chen', 'sellwood@harbortable.example',
    '807 SE Alderbank Street\nPortland, OR 97202', 'Leave with the host at the side entrance.')
  const kiosk = location(92, harbor, 'Waterfront Kiosk', 'Ira West', 'kiosk@harbortable.example',
    '20 River Walk\nPortland, OR 97204', 'Seasonal counter closed. Route new orders to Pearl District.')
  const studio = client(93, 'Morrow Design Studio', 'Taylor Ames', 'taylor@morrow.example',
    '66 NE Clay Street\nPortland, OR 97232', 'Buys welcome kits for new designers.')
  const campus = client(88, 'Pine Bridge College', 'Remy Patel', 'ap@pinebridge.example',
    '112 College Way\nSalem, OR 97301', 'Include department name on delivery slips.', 'supplies@pinebridge.example')
  const lab = location(76, campus, 'Design Lab', 'Dani Torres', 'lab@pinebridge.example',
    '80 Studio Lane, Room 12\nSalem, OR 97302', 'Deliver to the equipment desk.')
  const shop = client(70, 'Letterpress Corner', 'Ari Blum', 'orders@letterpress.example',
    '99 Main Street\nHillsboro, OR 97123', 'Wholesale stationery. Collects orders on Fridays.')
  const cowork = client(49, 'Union Loft Offices', 'Emil Ward', 'emil@unionloft.example',
    '315 Maple Street\nBeaverton, OR 97005', 'Separate desk equipment from shared office supplies.')
  const popup = client(91, 'Evergreen Pop-up', 'Lane Sun', 'lane@evergreen.example',
    '41 Pine Plaza\nPortland, OR 97205', 'Short-term retail lease ended.')
  client(3, 'West Bank Bindery', 'Kim Park', 'kim@westbank.example',
    '405 Center Drive\nTigard, OR 97223', 'Requested a sample notebook before placing the first order.')

  order(85, kiosk, 'paid', [[book, 6], [labels, 2]])
  order(79, popup, 'paid', [[tray, 6], [pen, 4]], { discount: 2000 })
  archive(70, tray)
  archive(69, popup)
  order(66, campus, 'paid', [[planner, 6], [markers, 12]])
  order(58, shop, 'paid', [[book, 36], [pouch, 12]], { discount: 4800 })
  archive(53, kiosk)
  order(47, studio, 'paid', [[stand, 3], [pen, 3], [book, 3]])
  order(41, sellwood, 'paid', [[labels, 12]])
  order(34, lab, 'paid', [[stand, 8], [markers, 6]])
  stock(book, 'receipt', 60, 'Reorder for campus orientation', at(31, 8, 23))
  order(28, cowork, 'paid', [[stand, 5], [planner, 4], [markers, 8]], { discount: 3500 })
  order(26, pearl, 'paid', [[book, 8], [pouch, 1]])
  order(23, null, 'paid', [[pen, 1]], { tax: 800 })
  order(21, harbor, 'paid', [[planner, 3], [pen, 6]])
  order(18, shop, 'paid', [[book, 50], [labels, 12], [pen, 10]], { discount: 7500 })
  stock(markers, 'issue', -2, 'Staff training room', at(17, 13, 12))
  order(16, studio, 'paid', [[stand, 4], [book, 4], [pouch, 4]])
  order(14, lab, 'unpaid', [[markers, 15], [book, 24]])
  order(12, sellwood, 'paid void', [[labels, 8]], { reason: 'Sealed rolls returned for a different label width.' })
  order(10, campus, 'paid', [[pouch, 12], [pen, 6]], { discount: 1800 })
  order(8, cowork, 'prepaid draft', [[book, 8], [markers, 4]])
  order(6, pearl, 'paid', [[labels, 4], [book, 4]])
  order(5, harbor, 'void', [[planner, 2]], { reason: 'Duplicate order from head office and Sellwood.' })
  order(4, sellwood, 'unpaid', [[planner, 5], [pen, 2]])
  stock(pouch, 'adjustment', -1, 'Torn zipper found during count', at(3, 8, 42))
  order(3, null, 'paid', [[pouch, 1], [pen, 2]], { tax: 800 })
  order(2, studio, 'paid', [[stand, 2], [book, 2], [pen, 2]])
  order(1, pearl, 'draft', [[book, 10], [pouch, 3]], { discount: 1000 })
  return business
}

function fernAndField() {
  const { business, at, product, stock, client, location, archive, order } = scenario(2, 'Fern & Field', '206', [
    'ada@fernfield.example', 'kai@fernfield.example', 'joel@fernfield.example', 'ivy@fernfield.example',
  ])
  const trowel = product('TR-101', 'Hand Trowel', 'Garden tools', 1450, 620, 5, 45, 'Stainless blade with a beech handle.')
  const pot = product('FP-204', 'Clay Planter', 'Planters', 1900, 720, 12, 90, 'Eight-inch terracotta pot with drainage hole.')
  const twine = product('SG-307', 'Garden Twine', 'Garden tools', 550, 200, 8, 60, 'Biodegradable jute, 200 feet per spool.')
  const soil = product('MX-020', 'Potting Mix', 'Soil & mulch', 1150, 490, 20, 180, 'Peat-free container blend, 20 liters.')
  const cedar = product('BX-036', 'Cedar Window Box', 'Planters', 6800, 2950, 4, 24, 'Three-foot planter with a fitted liner.')
  const lavender = product('LV-012', 'Lavender Flat', 'Live plants', 3600, 1580, 5, 36, 'Twelve English lavender starts.')
  const fern = product('FN-006', 'Sword Fern', 'Live plants', 1250, 510, 10, 80, 'Shade perennial in a six-inch nursery pot.')
  const rake = product('RK-018', 'Bamboo Rake', 'Garden tools', 2600, 1120, 2, 4, 'Retired model with a narrow head.')
  product('MT-002', 'Moisture Meter', 'Garden tools', 2400, 960, 3, 10, 'Analog probe for potted plants.')

  const nursery = client(97, 'June Street Nursery', 'Avery Cole', 'avery@junestreet.example',
    '910 June Street\nSeattle, WA 98103', 'Resale orders billed by store. Copy the central buyer.', 'buying@junestreet.example')
  const ballard = location(94, nursery, 'Ballard', 'Jo Ito', 'ballard@junestreet.example',
    '511 NW Locks Way\nSeattle, WA 98107', 'Use the north gate for pallets.', 'receiving@junestreet.example')
  const beacon = location(92, nursery, 'Beacon Hill', 'Maya Gill', 'beacon@junestreet.example',
    '81 Garden Row S\nSeattle, WA 98144', 'Accepts live plants Tuesday through Friday.')
  const ferry = location(89, nursery, 'Ferry Market', 'Robin Day', 'ferry@junestreet.example',
    '45 Wharf Road\nSeattle, WA 98104', 'Former weekend stall.')
  const shoreline = location(43, nursery, 'Shoreline', 'Drew Song', 'shoreline@junestreet.example',
    '151 Lake Place N\nShoreline, WA 98133', 'New store. Deliver planters and plants separately.')
  const parks = client(95, 'Cedar Loop Parks', 'Amal Reyes', 'crew@cedarloop.example',
    '60 Meadow Drive\nSeattle, WA 98115', 'Reserve native plants for volunteer work parties.')
  const hotel = client(80, 'The Lark Inn', 'Lee Harper', 'grounds@larkinn.example',
    '143 Harbor Court\nSeattle, WA 98121', 'Call the groundskeeper on arrival.')
  const roof = location(68, hotel, 'Rooftop Terrace', 'Mel Flores', 'terrace@larkinn.example',
    '143 Harbor Court, Level 8\nSeattle, WA 98121', 'Use the freight elevator.')
  const designer = client(65, 'Rain Garden Studio', 'Luca Shah', 'luca@raingarden.example',
    '710 Lakeview Lane\nSeattle, WA 98102', 'Landscaper picks up at the loading dock.')
  const club = client(32, 'Orchard School Garden', 'Finn Ellis', 'garden@orchardschool.example',
    '85 Cherry Bend\nSeattle, WA 98118', 'Volunteer-run garden. Group tools in sets of six.')
  const market = client(90, 'Fernbank Market', 'Bill Okafor', 'bill@fernbank.example',
    '20 Linden Avenue\nSeattle, WA 98117', 'Market closed after its final plant sale.')
  client(4, 'Willow Courtyard', 'Gia Bell', 'gia@willowcourt.example',
    '802 Alder Way\nSeattle, WA 98112', 'Awaiting courtyard measurements for a planter estimate.')

  order(86, market, 'paid', [[rake, 4], [trowel, 6]])
  order(82, ferry, 'paid', [[lavender, 3], [pot, 15]])
  archive(76, rake)
  archive(75, market)
  order(73, parks, 'paid', [[fern, 30], [soil, 24]], { discount: 4200 })
  order(61, roof, 'paid', [[cedar, 6], [lavender, 2], [soil, 6]], { tax: 1025 })
  archive(59, ferry)
  order(54, nursery, 'paid', [[trowel, 12], [twine, 18]])
  order(45, designer, 'paid', [[fern, 16], [soil, 15], [cedar, 5]], { discount: 5000 })
  order(38, ballard, 'paid', [[lavender, 8], [pot, 21]])
  order(32, null, 'paid', [[twine, 1]], { tax: 1025 })
  stock(pot, 'adjustment', -3, 'Cracked rims found on bottom shelf', at(30, 10, 27))
  order(29, shoreline, 'paid', [[cedar, 8], [pot, 20], [soil, 50]], { discount: 8200 })
  order(27, club, 'paid', [[trowel, 12], [twine, 6], [soil, 8]])
  order(24, beacon, 'paid', [[lavender, 9], [fern, 12]])
  order(20, parks, 'unpaid', [[fern, 15], [soil, 42]], { discount: 3000 })
  stock(soil, 'receipt', 80, 'Compost blend delivery · lot 417', at(19, 9, 18))
  order(17, hotel, 'paid', [[cedar, 3], [soil, 5]], { tax: 1025 })
  order(15, designer, 'void', [[fern, 5]], { reason: 'Installation postponed before pickup.' })
  order(13, null, 'paid', [[pot, 3], [soil, 1]], { tax: 1025 })
  order(11, ballard, 'paid', [[pot, 16], [twine, 10]])
  stock(lavender, 'issue', -2, 'Flats damaged by frost', at(10, 8, 16))
  order(9, roof, 'prepaid draft', [[fern, 4], [soil, 3]], { tax: 1025 })
  order(8, club, 'paid', [[trowel, 6], [soil, 12]])
  order(6, nursery, 'paid void', [[trowel, 4]], { reason: 'Buyer returned unopened tools from a duplicate shipment.' })
  order(5, beacon, 'unpaid', [[lavender, 12], [soil, 28]])
  order(4, null, 'paid', [[twine, 2], [trowel, 1]], { tax: 1025 })
  order(3, designer, 'paid', [[fern, 2], [soil, 6], [pot, 2]], { tax: 1025 })
  order(2, shoreline, 'draft', [[twine, 8], [soil, 24]], { discount: 1200 })
  order(1, parks, 'paid', [[soil, 22], [twine, 6]])
  return business
}

function cascade() {
  const { business, at, product, stock, client, location, archive, order } = scenario(3, 'Cascade Packaging', '415', [
    'rosa@cascade.example', 'jules@cascade.example', 'noor@cascade.example', 'lee@cascade.example',
  ])
  const box = product('BG-090', 'Fiber Clamshells', 'Takeout boxes', 5250, 3120, 24, 190, 'Case of 200 hinged nine-inch sugarcane boxes.')
  const bowl = product('KB-032', 'Kraft Bowls', 'Takeout boxes', 6350, 3800, 18, 110, 'Case of 300 bowls with matching lids, 32 oz.')
  const napkin = product('NP-400', 'Dinner Napkins', 'Paper goods', 2950, 1420, 30, 240, 'Two-ply natural napkins, 4,000 per case.')
  const bag = product('TG-250', 'Handled Carry Bags', 'Paper goods', 4100, 2375, 15, 125, 'Flat-bottom kraft bags, 250 per case.')
  const cup = product('CP-016', 'Cold Cups', 'Drinkware', 7400, 4850, 10, 96, 'Clear 16 oz cups, 1,000 per case.')
  const lid = product('LD-016', 'Flat Straw Lids', 'Drinkware', 3450, 1980, 10, 96, 'Fits the 16 oz cold cup, 1,000 per case.')
  const fork = product('FK-500', 'Wrapped Forks', 'Cutlery', 3750, 1920, 12, 85, 'Individually wrapped birch forks, 500 per case.')
  const kit = product('KT-100', 'Picnic Kits', 'Cutlery', 2800, 1510, 2, 12, 'Discontinued fork, knife and napkin sets.')
  product('SC-002', 'Sauce Cups', 'Takeout boxes', 1850, 950, 6, 28, 'Two-ounce portion cups with lids, 500 per case.')

  const chain = client(98, 'Golden Gate Kitchens', 'Sofia Vega', 'ap@goldengate.example',
    '12 Mission Plaza, Suite 5\nSan Francisco, CA 94105', 'Weekly standing order. Copy operations on all invoices.',
    'ops@goldengate.example', 'purchasing@goldengate.example')
  const mission = location(97, chain, 'Mission', 'Eli Tan', 'mission@goldengate.example',
    '3180 Valencia Lane\nSan Francisco, CA 94110', 'Deliver before 10 AM via the alley.', 'chef@goldengate.example')
  const sunset = location(96, chain, 'Outer Sunset', 'Ana Reed', 'sunset@goldengate.example',
    '800 Dune Avenue\nSan Francisco, CA 94122', 'No loading dock. Split pallets into stacks of six.')
  const marina = location(92, chain, 'Marina', 'Cory Brooks', 'marina@goldengate.example',
    '625 Bay Walk\nSan Francisco, CA 94123', 'Text the shift lead before unloading.')
  const pier = location(91, chain, 'Pier Stand', 'Kit Quinn', 'pier@goldengate.example',
    '7 Pier Lane\nSan Francisco, CA 94111', 'Temporary stand consolidated into Marina.')
  const coffee = client(94, 'Bay Fog Coffee', 'Grace Han', 'billing@bayfog.example',
    '910 Juniper Street\nSan Francisco, CA 94103', 'Always ship matching cup and lid counts.')
  const cafe = location(80, coffee, 'Noe Valley', 'Pia Morris', 'noe@bayfog.example',
    '85 Church Lane\nSan Francisco, CA 94114', 'Store deliveries behind the espresso bar.')
  const cart = location(61, coffee, 'Civic Center Cart', 'Wes Fox', 'cart@bayfog.example',
    '12 Civic Square\nSan Francisco, CA 94102', 'Small shipments only. No on-site storage.')
  const caterer = client(83, 'Marigold Catering', 'Neha Ray', 'events@marigold.example',
    '101 Prep Court\nSouth San Francisco, CA 94080', 'Confirm head count before releasing event orders.', 'ap@marigold.example')
  const truck = client(52, 'Tidal Taco Truck', 'Ben Diaz', 'ben@tidaltaco.example',
    '18 Port Street\nSan Francisco, CA 94124', 'Pickup at warehouse counter.')
  const deli = client(37, 'Presidio Deli', 'April Shaw', 'orders@presidiodeli.example',
    '220 Laurel Way\nSan Francisco, CA 94118', 'Keep fiber boxes dry. Call if rain is expected.')
  const festival = client(96, 'Seabird Food Fair', 'Lou Ng', 'lou@seabirdfair.example',
    '50 Marina Green\nSan Francisco, CA 94123', 'One-time bulk order for a weekend festival.')
  client(2, 'Clement Dumpling House', 'Jin Liu', 'jin@clementdumpling.example',
    '90 Clement Court\nSan Francisco, CA 94121', 'Testing sauce cup lids for a new delivery menu.')

  order(88, festival, 'paid', [[kit, 12], [box, 15], [napkin, 10]], { discount: 9000 })
  archive(81, kit)
  archive(79, festival)
  order(77, pier, 'paid', [[bowl, 8], [fork, 6]])
  order(70, mission, 'paid', [[box, 32], [bag, 12], [napkin, 24]])
  order(64, cafe, 'paid', [[cup, 24], [lid, 24], [napkin, 4]])
  archive(57, pier)
  order(55, caterer, 'paid', [[bowl, 22], [fork, 18], [napkin, 18]], { discount: 16000 })
  order(48, truck, 'paid', [[box, 4], [bag, 2]], { tax: 862 })
  order(39, marina, 'paid', [[box, 24], [bowl, 12], [bag, 16]])
  order(35, cart, 'paid', [[cup, 3], [lid, 3]])
  order(31, chain, 'paid', [[napkin, 40], [fork, 16]], { discount: 8500 })
  stock(box, 'receipt', 96, 'Inbound pallet · PO 8041', at(30, 8, 47))
  order(28, sunset, 'paid', [[box, 40], [bag, 20], [fork, 8]])
  order(25, deli, 'paid', [[box, 12], [bag, 4]], { tax: 862 })
  order(22, coffee, 'paid', [[cup, 36], [lid, 36], [napkin, 12]], { discount: 20000 })
  order(20, caterer, 'unpaid', [[bowl, 48], [fork, 24], [napkin, 30], [bag, 30]], { discount: 32000 })
  stock(bag, 'issue', -2, 'Samples for restaurant trade show', at(18, 12, 35))
  order(17, chain, 'paid void', [[box, 10]], { reason: 'Central order returned after branch fulfilled it locally.' })
  order(15, mission, 'paid', [[box, 42], [napkin, 24]])
  order(13, null, 'paid', [[napkin, 1]], { tax: 862 })
  order(11, cafe, 'paid', [[cup, 18], [lid, 18]])
  order(9, truck, 'prepaid draft', [[box, 5], [napkin, 2]], { tax: 862 })
  order(8, cart, 'paid', [[cup, 5], [lid, 5], [napkin, 1]])
  stock(lid, 'adjustment', -1, 'Crushed carton during unloading', at(7, 14, 11))
  order(6, marina, 'unpaid', [[bowl, 20], [fork, 9], [napkin, 18]])
  order(5, sunset, 'void', [[bag, 12]], { reason: 'Wrong bag size picked. Cases returned to shelf.' })
  order(4, deli, 'paid', [[box, 18], [bag, 8]], { tax: 862 })
  order(3, mission, 'paid', [[box, 50], [bag, 18], [napkin, 20]], { discount: 18000 })
  order(2, caterer, 'unpaid', [[cup, 8], [lid, 8], [napkin, 15]])
  order(1, sunset, 'draft', [[box, 28], [bag, 10], [napkin, 12]], { discount: 7500 })
  return business
}

export function seedBusinesses(): DemoBusiness[] {
  return [northline(), fernAndField(), cascade()]
}
