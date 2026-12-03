function getTimeRange() {
    const now = new Date();
    const predictionDate = new Date(
        Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
    );

    if (now.getHours() >= 23) {
        predictionDate.setUTCDate(predictionDate.getUTCDate() + 1);
    }

    const end = new Date(predictionDate);
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - 3);

    return { start, end, predictionDate };
}

async function fetchKunna(timeStart, timeEnd) {
    const url = process.env.KUNNA_URL;
    const token = process.env.TOKEN;
    const alias = process.env.KUNNA_ALIAS;

    const body = {
        time_range: {
            start: timeStart.toISOString(),
            end: timeEnd.toISOString()
        },
        aggregation: {
            operations: 'sum',
            interval_minutes: 1440,
            group_by: 'device_id'
        },
        filters: [
            { field: 'device_id', values: [alias] },
            { field: 'magnitude', values: ['electricityfacility'] }
        ],
        export_format: 'json'
    };

    const response = await fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'x-token-open-api': token
        },
        body: JSON.stringify(body)
    });

    if (!response.ok) {
        const err = new Error(`KUNNA_BAD_STATUS: ${response.status}`);
        err.code = 'KUNNA_ERROR';
        throw err;
    }

    return response.json();
}

function processMeasurements(data) {
    const records = data?.data?.records;

    if (!Array.isArray(records)) {
        const err = new Error('KUNNA_INVALID_RESULT');
        err.code = 'KUNNA_ERROR';
        throw err;
    }

    const measurements = records
        .map(r => ({
            timestamp: new Date(r.timestamp),
            consumption: Number(r.value)
        }))
        .filter(m => !Number.isNaN(m.timestamp.getTime()) && Number.isFinite(m.consumption))
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, 3);

    if (measurements.length < 3) {
        const err = new Error(`Se esperaban 3 medidas de KUNNA y llegaron ${measurements.length}`);
        err.code = 'KUNNA_ERROR';
        throw err;
    }

    return measurements;
}

function buildFeatures(measurements, predictionDate) {
    const consumo_t = measurements[0].consumption;
    const consumo_t_1 = measurements[1].consumption;
    const consumo_t_2 = measurements[2].consumption;

    const hora = predictionDate.getUTCHours();
    const dia_semana = (predictionDate.getUTCDay() + 6) % 7; // Lunes = 0
    const mes = predictionDate.getUTCMonth() + 1;            // 1 - 12
    const dia_mes = predictionDate.getUTCDate();             // 1 - 31

    return [consumo_t, consumo_t_1, consumo_t_2, hora, dia_semana, mes, dia_mes];
}

async function acquireSample() {
    const timeRange = getTimeRange();
    const data = await fetchKunna(timeRange.start, timeRange.end);
    const measurements = processMeasurements(data);
    const features = buildFeatures(measurements, timeRange.predictionDate);

    return {
        source: 'KUNNA',
        deviceId: process.env.KUNNA_ALIAS,
        magnitude: 'electricityfacility',
        metric: 'kWh',
        timeStart: timeRange.start,
        timeEnd: timeRange.end,
        predictionDate: timeRange.predictionDate,
        measurements,
        features,
        featureCount: features.length
    };
}

module.exports = {
    acquireSample
};