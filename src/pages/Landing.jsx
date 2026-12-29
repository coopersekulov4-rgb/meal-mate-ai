import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon, Logo } from '../components/ui.jsx';
import { useApp } from '../state/AppContext.jsx';

const BENEFITS = [
  { icon: 'sparkle', title: 'Plans built around you', text: 'Calorie and protein targets are estimated from your age, activity level and goal — then a full 7-day plan is generated to match.' },
  { icon: 'shield', title: 'Allergy & diet safe by design', text: 'Every recipe is checked against your allergies, intolerances and dietary style before it can appear in your week. No surprises.' },
  { icon: 'cart', title: 'One-tap grocery list', text: 'Ingredients from the whole week are combined, grouped by aisle, and priced — so you can see the shop before you leave home.' },
  { icon: 'chat', title: 'An assistant that edits your plan', text: 'Ask for a cheaper Thursday, more protein or ideas for what is already in the fridge. MealMate AI changes the plan for you.' },
];

const PREVIEWS = [
  {
    eyebrow: 'AI meal planner',
    title: 'Seven days, three to five meals a day, zero guesswork.',
    text: 'Generate breakfast, lunch, dinner and snacks for the week with real recipes: quantities, prep and cook times, quick method, and estimated macros. Not sure about a meal? Swap it in one tap for something cheaper, higher protein or lighter.',
    image: '/images/chicken-bowl.jpg',
    reverse: false,
    points: ['Estimated calories, protein, carbs and fat per serve', 'Under 30-minute prep on most meals', 'Nothing repeated more than you would like'],
  },
  {
    eyebrow: 'Recipe library',
    title: 'A beautifully photographed library you will actually cook from.',
    text: 'Search and filter by meal type, diet and calories. Save your favourites and they will show up early in your next plan. Every recipe has full quantities, clear steps and estimated cost per serve.',
    image: '/images/salad-plate.jpg',
    reverse: true,
    points: ['36+ chef-tested recipes', 'Vegan, vegetarian, gluten-free and dairy-free filters', 'Favourite recipes prioritised in future plans'],
  },
  {
    eyebrow: 'Grocery list & budget',
    title: 'Know the cost of your week before you shop.',
    text: 'Your weekly plan becomes a single grocery list with running quantities, grouped by produce, protein, pantry and more. Tick items off as you shop and compare the estimated total against your budget.',
    image: '/images/wrap.jpg',
    reverse: false,
    points: ['Quantities combined across every meal', 'Tick off items as you go — saved to your account', 'Estimated weekly cost vs your grocery budget'],
  },
  {
    eyebrow: 'AI food assistant',
    title: 'Your plan, edited by conversation.',
    text: 'Ask "make my meals cheaper", "replace Monday dinner" or "I have eggs, spinach and rice — what can I make?". The assistant answers using your profile and plan, and can apply the change there and then.',
    image: '/images/grain-bowl.jpg',
    reverse: true,
    points: ['Answers use your allergies and targets', 'Applies swaps directly to your weekly plan', 'Unlimited chats on Premium'],
  },
];

const FAQS = [
  { q: 'How does MealMate AI personalise my plan?', a: 'Your age, activity level, goal, dietary preferences, allergies, foods you love or dislike, budget and how many meals you eat a day are used to calculate estimated targets and to filter and rank recipes. When AI is connected, the model picks your week from a safe list of recipes; without it, the built-in planner applies the same rules deterministically.' },
  { q: 'Are the nutrition numbers exact?', a: 'No — every calorie, macro and cost figure in MealMate AI is an estimate, not a lab measurement or medical advice. Values are shown per serve with an estimate label throughout the app.' },
  { q: 'How are allergies handled?', a: 'Recipes are tagged for gluten, dairy, egg, nuts, peanuts, soy, sesame, fish and shellfish. Anything matching your allergies or intolerances is removed before a plan is generated or a meal is swapped.' },
  { q: 'What does Premium add?', a: 'Free gives you one new meal plan a week, up to 8 saved recipes and 5 assistant messages a day. Premium ($9.99/month or $79.99/year AUD) removes every limit: unlimited plans, meal swaps, unlimited favourites and unlimited AI assistant.' },
  { q: 'Can I cancel Premium?', a: 'Yes. Premium subscriptions can be cancelled at any time and stay active until the end of the current billing period.' },
];

export default function Landing() {
  const { user, meta } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);
  const prices = meta?.prices || { monthly: { amount: 999 }, annual: { amount: 7999 } };
  const fmt = (c) => `$${(c.amount / 100).toFixed(2)}`;

  return (
    <div className="landing">
      <header className="site-header">
        <div className="container header-inner">
          <Logo />
          <nav className={`site-nav ${menuOpen ? 'open' : ''}`} aria-label="Main">
            <a href="#benefits" onClick={() => setMenuOpen(false)}>Benefits</a>
            <a href="#preview" onClick={() => setMenuOpen(false)}>Features</a>
            <a href="#how" onClick={() => setMenuOpen(false)}>How it works</a>
            <a href="#pricing" onClick={() => setMenuOpen(false)}>Pricing</a>
            <div className="nav-actions-mobile">
              {user ? (
                <Link to="/app/dashboard" className="btn btn-primary btn-block">Open dashboard</Link>
              ) : (
                <>
                  <Link to="/login" className="btn btn-ghost btn-block">Log in</Link>
                  <Link to="/signup" className="btn btn-primary btn-block">Start free</Link>
                </>
              )}
            </div>
          </nav>
          <div className="header-actions">
            {user ? (
              <Link to="/app/dashboard" className="btn btn-primary btn-sm">Open dashboard</Link>
            ) : (
              <>
                <Link to="/login" className="btn btn-ghost btn-sm">Log in</Link>
                <Link to="/signup" className="btn btn-primary btn-sm">Get started free</Link>
              </>
            )}
          </div>
          <button type="button" className="menu-btn" onClick={() => setMenuOpen((v) => !v)} aria-label="Toggle menu" aria-expanded={menuOpen}>
            <Icon name={menuOpen ? 'x' : 'menu'} size={22} />
          </button>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="container hero-grid">
            <div className="hero-copy">
              <span className="eyebrow-pill"><Icon name="sparkle" size={15} /> AI meal planning, tuned to your body and budget</span>
              <h1>Your entire week of eating, <span className="accent">planned by AI.</span></h1>
              <p className="hero-lede">
                MealMate AI turns your goals, dietary needs and weekly budget into a personalised 7-day meal plan — with recipes,
                estimated macros and a ready-to-shop grocery list.
              </p>
              <div className="hero-ctas">
                <Link to={user ? '/app/dashboard' : '/signup'} className="btn btn-primary btn-lg">
                  {user ? 'Open your dashboard' : 'Plan my week free'} <Icon name="arrowRight" size={18} />
                </Link>
                <a href="#preview" className="btn btn-outline btn-lg">See how it works</a>
              </div>
              <ul className="hero-trust">
                <li><Icon name="check" size={16} /> 7-day plans in seconds</li>
                <li><Icon name="check" size={16} /> Allergy & diet aware</li>
                <li><Icon name="check" size={16} /> Premium from $9.99 AUD/mo</li>
              </ul>
            </div>
            <div className="hero-visual">
              <div className="hero-photo-main">
                <img src="/images/salad-bowl.jpg" alt="A vibrant, healthy grain and vegetable bowl" fetchpriority="high" />
              </div>
              <div className="hero-photo-side">
                <img src="/images/avocado-toast.jpg" alt="Avocado toast with poached egg" loading="lazy" />
              </div>
              <div className="float-card float-card-a">
                <span className="float-icon"><Icon name="flame" size={16} /></span>
                <div><strong>2,140 kcal</strong><small>Today · ~148 g protein</small></div>
              </div>
              <div className="float-card float-card-b">
                <span className="float-icon"><Icon name="cart" size={16} /></span>
                <div><strong>Grocery list ready</strong><small>24 items · est. $94.20</small></div>
              </div>
              <div className="float-badge"><Icon name="leaf" size={14} /> Plant-forward</div>
            </div>
          </div>
        </section>

        <section className="stats-strip">
          <div className="container stats-grid">
            <div><strong>7 days</strong><span>planned in one tap</span></div>
            <div><strong>36+</strong><span>recipes with full method</span></div>
            <div><strong>9</strong><span>allergen groups filtered</span></div>
            <div><strong>~60 s</strong><span>from sign-up to plan</span></div>
          </div>
        </section>

        <section id="benefits" className="section">
          <div className="container">
            <div className="section-head">
              <p className="eyebrow">Why MealMate AI</p>
              <h2>Eat better, spend less, hit your goals — without the Sunday spreadsheet.</h2>
            </div>
            <div className="benefit-grid">
              {BENEFITS.map((b, i) => (
                <article className="benefit-card fade-up" style={{ animationDelay: `${i * 90}ms` }} key={b.title}>
                  <span className="benefit-icon"><Icon name={b.icon} size={22} /></span>
                  <h3>{b.title}</h3>
                  <p>{b.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="preview" className="section section-cream">
          <div className="container">
            <div className="section-head center">
              <p className="eyebrow">Feature previews</p>
              <h2>Everything you need for the week, in one calm place.</h2>
            </div>
            <div className="preview-list">
              {PREVIEWS.map((p) => (
                <article className={`preview-row ${p.reverse ? 'reverse' : ''}`} key={p.eyebrow}>
                  <div className="preview-media">
                    <img src={p.image} alt={p.title} loading="lazy" />
                    <div className="preview-frame" aria-hidden="true" />
                  </div>
                  <div className="preview-copy">
                    <p className="eyebrow">{p.eyebrow}</p>
                    <h3>{p.title}</h3>
                    <p>{p.text}</p>
                    <ul className="check-list">
                      {p.points.map((pt) => <li key={pt}><Icon name="check" size={16} /> {pt}</li>)}
                    </ul>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="how" className="section">
          <div className="container">
            <div className="section-head center">
              <p className="eyebrow">How it works</p>
              <h2>Three steps to this week, sorted.</h2>
            </div>
            <div className="steps-grid">
              {[
                { n: '01', t: 'Tell us about you', d: 'Goal, age, activity, diet, allergies, foods you love and hate, budget and meals per day.' },
                { n: '02', t: 'Generate your week', d: 'MealMate AI builds a 7-day plan with recipes, estimated macros and a costed grocery list.' },
                { n: '03', t: 'Shop, cook, adjust', d: 'Tick off groceries, follow the recipes, and ask the assistant to swap meals whenever life changes.' },
              ].map((s, i) => (
                <div className="step-card fade-up" style={{ animationDelay: `${i * 110}ms` }} key={s.n}>
                  <span className="step-num">{s.n}</span>
                  <h3>{s.t}</h3>
                  <p>{s.d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="section section-forest">
          <div className="container">
            <div className="section-head center light">
              <p className="eyebrow">Pricing</p>
              <h2>Start free. Go Premium when you want it all.</h2>
              <p className="section-sub">All prices in Australian dollars. Cancel Premium any time.</p>
            </div>
            <div className="pricing-grid">
              <article className="price-card">
                <h3>Free</h3>
                <div className="price-amount"><span>$0</span><em>forever</em></div>
                <p className="price-desc">Try personalised meal planning on us.</p>
                <ul className="price-features">
                  <li><Icon name="check" size={16} /> 1 new 7-day meal plan per week</li>
                  <li><Icon name="check" size={16} /> Full recipes with ingredients & method</li>
                  <li><Icon name="check" size={16} /> Grocery list grouped by aisle</li>
                  <li><Icon name="check" size={16} /> Save up to 8 favourite recipes</li>
                  <li><Icon name="check" size={16} /> 5 AI assistant messages a day</li>
                  <li className="off"><Icon name="x" size={16} /> Meal-by-meal swaps</li>
                </ul>
                <Link to={user ? '/app/dashboard' : '/signup'} className="btn btn-outline-light btn-block">Start free</Link>
              </article>
              <article className="price-card">
                <h3>Premium monthly</h3>
                <div className="price-amount"><span>{fmt(prices.monthly)}</span><em>AUD / month</em></div>
                <p className="price-desc">Everything, unlimited, month to month.</p>
                <ul className="price-features">
                  <li><Icon name="check" size={16} /> Unlimited meal plan generations</li>
                  <li><Icon name="check" size={16} /> Swap any meal in one tap</li>
                  <li><Icon name="check" size={16} /> Advanced personalisation modes</li>
                  <li><Icon name="check" size={16} /> Unlimited AI food assistant</li>
                  <li><Icon name="check" size={16} /> Unlimited saved recipes</li>
                </ul>
                <Link to={user ? '/app/subscription' : '/signup?plan=monthly'} className="btn btn-outline-light btn-block">Choose monthly</Link>
              </article>
              <article className="price-card featured">
                <span className="featured-badge">Best value · save 33%</span>
                <h3>Premium annual</h3>
                <div className="price-amount"><span>{fmt(prices.annual)}</span><em>AUD / year</em></div>
                <p className="price-desc">Two months free compared with monthly.</p>
                <ul className="price-features">
                  <li><Icon name="check" size={16} /> Everything in Premium monthly</li>
                  <li><Icon name="check" size={16} /> Unlimited meal plans & swaps</li>
                  <li><Icon name="check" size={16} /> Unlimited AI assistant chats</li>
                  <li><Icon name="check" size={16} /> Priority access to new features</li>
                  <li><Icon name="check" size={16} /> Locked-in annual price</li>
                </ul>
                <Link to={user ? '/app/subscription?interval=annual' : '/signup?plan=annual'} className="btn btn-primary btn-block">Choose annual</Link>
              </article>
            </div>
            <p className="pricing-foot">Premium is a recurring subscription billed through Stripe. Nutrition values and grocery costs shown in the app are estimates.</p>
          </div>
        </section>

        <section id="faq" className="section section-cream">
          <div className="container faq-wrap">
            <div className="section-head">
              <p className="eyebrow">Questions</p>
              <h2>Good to know.</h2>
            </div>
            <div className="faq-list">
              {FAQS.map((f, i) => (
                <div className={`faq-item ${openFaq === i ? 'open' : ''}`} key={f.q}>
                  <button type="button" onClick={() => setOpenFaq(openFaq === i ? -1 : i)} aria-expanded={openFaq === i}>
                    <span>{f.q}</span><Icon name={openFaq === i ? 'x' : 'plus'} size={18} />
                  </button>
                  {openFaq === i ? <p>{f.a}</p> : null}
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="cta-band">
          <div className="container cta-inner">
            <div>
              <h2>This week's meals could already be planned.</h2>
              <p>Answer a few questions and get a personalised 7-day plan in about a minute.</p>
            </div>
            <Link to={user ? '/app/dashboard' : '/signup'} className="btn btn-cream btn-lg">
              {user ? 'Open dashboard' : 'Start planning free'} <Icon name="arrowRight" size={18} />
            </Link>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container footer-grid">
          <div>
            <Logo small />
            <p className="footer-tag">Your entire week of eating, planned by AI.</p>
          </div>
          <div className="footer-links">
            <a href="#benefits">Benefits</a>
            <a href="#preview">Features</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </div>
          <div className="footer-legal">
            <Link to="/login">Log in</Link>
            <Link to="/signup">Create account</Link>
          </div>
        </div>
        <div className="container footer-note">
          <p>MealMate AI provides general wellness guidance only. Nutritional values, macros and grocery costs are estimates and are not medical advice. Always check labels and consult a health professional about allergies or medical conditions.</p>
          <p>© {new Date().getFullYear()} MealMate AI.</p>
        </div>
      </footer>
    </div>
  );
}
