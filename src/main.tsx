import { createRoot } from 'react-dom/client'
import './index.css'
import { AuthPage } from './AuthPage.tsx'
import { LandingPage } from './LandingPage.tsx'
import { MyBooksPage } from './MyBooksPage.tsx'
import { OwnerBookPage } from './OwnerBookPage.tsx'
import { OwnerCollectionPage } from './collection/OwnerCollectionPage.tsx'
import { PersonalInvitationPage } from './collection/PersonalInvitationPage.tsx'
import { InvitationDesigner } from './collection/InvitationDesigner.tsx'
import { CollectionTrialPage } from './collection/CollectionTrialPage.tsx'
import { PageInviteEditorPage } from './PageInviteEditorPage.tsx'
import { PublicPage } from './PublicPage.tsx'
import { JoinPage } from './JoinPage.tsx'
import { OrganizerContributionsPage } from './OrganizerContributionsPage.tsx'
import { BookViewerPage } from './BookViewerPage.tsx'
import { InviteCtaPage } from './InviteCtaPage.tsx'
import { EventGuestbookQrPage } from './EventGuestbookQrPage.tsx'
import { PurchasePage } from './PurchasePage.tsx'
import { GiftRedeemPage } from './GiftRedeemPage.tsx'
import { CoverEditorPage } from './CoverEditorPage.tsx'
import { DedicationCapturePage } from './DedicationCapturePage.tsx'
import { OwnerMemoryEditorPage } from './OwnerMemoryEditorPage.tsx'
import { HelpPage } from './HelpPage.tsx'
import { initializeAppLanguage } from './i18n'

initializeAppLanguage()

const path = window.location.pathname
const ownerBookMatch = path.match(/^\/my-books\/([^/]+)$/)
const ownerCollectionMatch = path.match(/^\/my-books\/([^/]+)\/materials$/)
const pageInviteMatch = path.match(/^\/p\/([^/]+)$/)
const personalInvitationMatch = path.match(/^\/invitation\/([^/]+)$/)
const invitationDesignerMatch = path.match(/^\/my-books\/([^/]+)\/invitation$/)
const publicPageMatch = path.match(/^\/share\/([^/]+)$/)
const joinMatch = path.match(/^\/join\/([^/]+)$/)
const organizerMatch = path.match(/^\/organizer\/([^/]+)\/contributions$/)
const bookViewMatch = path.match(/^\/book\/([^/]+)\/view$/)
const eventQrMatch = path.match(/^\/my-books\/([^/]+)\/event-qr$/)
const giftMatch = path.match(/^\/gift\/([^/]+)$/)
const coverEditorMatch = path.match(/^\/my-books\/([^/]+)\/cover$/)
const dedicationCaptureMatch = path.match(/^\/my-books\/([^/]+)\/dedication\/([^/]+)$/)
const ownerMemoryMatch = path.match(/^\/my-books\/([^/]+)\/memory\/([^/]+)$/)
const DEMO_BOOK_ID = 'book-12b'

const root = path === '/collection/try'
  ? <CollectionTrialPage />
  : personalInvitationMatch
  ? <PersonalInvitationPage token={decodeURIComponent(personalInvitationMatch[1])} />
  : invitationDesignerMatch
  ? <InvitationDesigner bookId={decodeURIComponent(invitationDesignerMatch[1])} />
  : path === '/'
  ? <LandingPage />
  : path === '/help' || path === '/help/quick'
    ? <HelpPage kind="quick" />
  : path === '/help/detailed'
    ? <HelpPage kind="detailed" />
  : path === '/faq'
    ? <HelpPage kind="faq" />
  : path === '/login'
    ? <AuthPage />
  : path === '/purchase'
    ? <PurchasePage />
  : path === '/nekem-is-kell'
    ? <InviteCtaPage />
  : giftMatch
    ? <GiftRedeemPage token={decodeURIComponent(giftMatch[1])} />
  : coverEditorMatch
    ? <CoverEditorPage bookId={decodeURIComponent(coverEditorMatch[1])} />
  : dedicationCaptureMatch
    ? <DedicationCapturePage bookId={decodeURIComponent(dedicationCaptureMatch[1])} pageId={decodeURIComponent(dedicationCaptureMatch[2])} />
  : ownerMemoryMatch
    ? <OwnerMemoryEditorPage bookId={decodeURIComponent(ownerMemoryMatch[1])} pageId={decodeURIComponent(ownerMemoryMatch[2])} />
  : eventQrMatch
    ? <EventGuestbookQrPage bookId={decodeURIComponent(eventQrMatch[1])} />
  : ownerCollectionMatch
    ? <OwnerCollectionPage bookId={decodeURIComponent(ownerCollectionMatch[1])} />
  : path === '/my-books'
    ? <MyBooksPage />
    : ownerBookMatch
      ? <OwnerBookPage bookId={decodeURIComponent(ownerBookMatch[1])} />
      : pageInviteMatch
        ? <PageInviteEditorPage token={decodeURIComponent(pageInviteMatch[1])} />
        : publicPageMatch
          ? <PublicPage token={decodeURIComponent(publicPageMatch[1])} />
          : joinMatch
            ? <JoinPage token={decodeURIComponent(joinMatch[1])} />
            : organizerMatch
              ? <OrganizerContributionsPage bookId={decodeURIComponent(organizerMatch[1])} />
              : bookViewMatch
                ? <BookViewerPage bookId={decodeURIComponent(bookViewMatch[1])} />
                : path === '/demo'
                  ? <BookViewerPage bookId={DEMO_BOOK_ID} />
                  : <LandingPage />

createRoot(document.getElementById('root')!).render(root)
