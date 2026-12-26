import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Lock, Rotate3d, Sparkles } from 'lucide-react';
import { getSkinById, SKIN_CATALOG, type SkinId } from '../game/skins';
import type { HudSnapshot } from '../game/types';

interface ShopModalProps {
  hud: HudSnapshot;
  onClose: () => void;
  onSelectSkin: (id: SkinId) => void;
  onBuySkin: (id: SkinId) => void;
  onEquipSkin: (id: SkinId) => void;
  onRotate: (deltaRad: number) => void;
  onEndRotate: () => void;
}

export const ShopModal: React.FC<ShopModalProps> = ({
  hud,
  onClose,
  onSelectSkin,
  onBuySkin,
  onEquipSkin,
  onRotate,
  onEndRotate,
}) => {
  const draggingRef = useRef(false);
  const lastXRef = useRef(0);
  const [flashActive, setFlashActive] = useState(false);

  const selected = getSkinById(hud.previewSkin);
  const isOwned = hud.unlockedSkins.includes(selected.id);
  const isEquipped = hud.equippedSkin === selected.id;
  const canAfford = hud.totalEnergy >= selected.price;
  const deficit = Math.max(0, selected.price - hud.totalEnergy);

  // Emissive celebration pulse when a skin purchase succeeds
  useEffect(() => {
    if (hud.purchaseFlashId === 0) return;
    const startTimer = window.setTimeout(() => setFlashActive(true), 0);
    const endTimer = window.setTimeout(() => setFlashActive(false), 680);
    return () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(endTimer);
    };
  }, [hud.purchaseFlashId]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    lastXRef.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    const dx = e.clientX - lastXRef.current;
    lastXRef.current = e.clientX;
    onRotate(dx * 0.012);
  };

  const handlePointerEnd = () => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    onEndRotate();
  };

  return (
    <div
      className={`overlay-layer overlay-interactive shop-overlay ${flashActive ? 'shop-purchase-flash' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Curse Path Character Skin Shop"
    >
      {/* Top Bar: Back + Title + Live Curse Energy Coin Balance */}
      <div className="shop-header">
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          aria-label="Return to title screen"
        >
          <ArrowLeft size={20} aria-hidden="true" />
        </button>

        <div className="shop-title-group">
          <h2 className="shop-heading">Skin Vault</h2>
          <span className="shop-sub">High-Poly Runner Relics</span>
        </div>

        <div className="stat-chip shop-balance-chip" aria-label={`Curse Energy balance ${hud.totalEnergy}`}>
          <img src="/assets/energy-orb.png" alt="" aria-hidden="true" className="icon-img" />
          <span>{hud.totalEnergy.toLocaleString()}</span>
        </div>
      </div>

      {/* Interactive 3D Pedestal Drag-to-Rotate Viewport */}
      <div
        className="shop-stage-touchzone"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        aria-label={`3D preview of ${selected.name}. Drag left or right to rotate.`}
      >
        <div className="shop-rotate-pill">
          <Rotate3d size={14} aria-hidden="true" />
          <span>Drag to Rotate</span>
        </div>
      </div>

      {/* Bottom Dark-Noir Glass Showcase & Skin Cards Drawer */}
      <div className="shop-drawer" data-ui-interactive="true">
        {/* Selected Skin Info + Primary Buy / Equip / Equipped CTA */}
        <div className="shop-selected-bar">
          <div className="shop-selected-meta">
            <div className="shop-selected-title-row">
              <span className={`shop-tier-tag tone-${selected.tone}`}>{selected.tier}</span>
              <h3 className="shop-skin-name">{selected.name}</h3>
            </div>
            <p className="shop-skin-desc">{selected.description}</p>
          </div>

          <div className="shop-action-wrap">
            {isEquipped ? (
              <button type="button" className="shop-cta equipped" disabled>
                <Check size={17} aria-hidden="true" />
                <span>Equipped</span>
              </button>
            ) : isOwned ? (
              <button
                type="button"
                className="shop-cta equip"
                onClick={() => onEquipSkin(selected.id)}
              >
                <Sparkles size={17} aria-hidden="true" />
                <span>Equip</span>
              </button>
            ) : (
              <button
                type="button"
                className={`shop-cta ${canAfford ? 'buy' : 'locked'}`}
                disabled={!canAfford}
                onClick={() => onBuySkin(selected.id)}
                aria-label={
                  canAfford
                    ? `Buy ${selected.name} for ${selected.price.toLocaleString()} Curse Energy`
                    : `Need ${deficit.toLocaleString()} more Curse Energy to buy ${selected.name}`
                }
              >
                {canAfford ? (
                  <>
                    <img src="/assets/energy-orb.png" alt="" aria-hidden="true" className="icon-img" style={{ width: 18, height: 18 }} />
                    <span>Buy · {selected.price.toLocaleString()}</span>
                  </>
                ) : (
                  <>
                    <Lock size={15} aria-hidden="true" />
                    <span>Need {deficit.toLocaleString()} More</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* 4 Skin Selector Cards (Default + 1,000 + 5,000 + 10,000) */}
        <div className="shop-cards-grid" role="listbox" aria-label="Available runner skins">
          {SKIN_CATALOG.map((skin) => {
            const owned = hud.unlockedSkins.includes(skin.id);
            const equipped = hud.equippedSkin === skin.id;
            const active = hud.previewSkin === skin.id;
            const affordable = !owned && hud.totalEnergy >= skin.price;

            return (
              <button
                key={skin.id}
                type="button"
                role="option"
                aria-selected={active}
                className={`skin-card tone-${skin.tone} ${active ? 'selected' : ''} ${equipped ? 'is-equipped' : ''}`}
                onClick={() => onSelectSkin(skin.id)}
              >
                <div className="skin-card-top">
                  <span
                    className="skin-swatch"
                    style={{ background: skin.accentCss, boxShadow: `0 0 12px ${skin.accentCss}` }}
                    aria-hidden="true"
                  />
                  {equipped ? (
                    <span className="skin-badge equipped">Equipped</span>
                  ) : owned ? (
                    <span className="skin-badge owned">Owned</span>
                  ) : (
                    <span className={`skin-badge ${affordable ? 'affordable' : 'locked'}`}>
                      <Lock size={10} aria-hidden="true" />
                      {affordable ? 'Unlock' : 'Locked'}
                    </span>
                  )}
                </div>

                <div className="skin-card-name">{skin.name}</div>

                <div className="skin-card-price">
                  {skin.price === 0 ? (
                    <span className="skin-free-label">Free Starter</span>
                  ) : owned ? (
                    <span className="skin-owned-label">Unlocked</span>
                  ) : (
                    <>
                      <img
                        src="/assets/energy-orb.png"
                        alt=""
                        aria-hidden="true"
                        className="icon-img"
                        style={{ width: 15, height: 15 }}
                      />
                      <span>{skin.price.toLocaleString()}</span>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
